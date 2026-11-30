#!/usr/bin/env python3
"""
ETL Pipeline: Load all extracted COA ROSA CSVs (CY-2002, CY-2009..CY-2024)
into clean, strongly typed Parquet datasets under `python/parquet/`.

Outputs:
  - parquet/salaries_by_agency.parquet           (2009-2024: per person x agency x position, with sector_group & region)
  - parquet/officials_ranked.parquet             (2002, 2009-2024: deduplicated per person per year, ranked)
  - parquet/officials_alphabetical.parquet       (2009-2024: deduplicated per person per year, alphabetical)
  - parquet/details_person_summary.parquet       (2009-2024: per person per year with full pay component breakdown + TIN)
  - parquet/details_position_breakdown.parquet   (2009-2024: per person x position x agency with components + months_served)
  - parquet/indirect_benefits_summary.parquet    (2015-2024: peso/USD/converted/total indirect benefits)
  - parquet/indirect_benefits_details.parquet    (2017-2024: itemized indirect benefits by allowance type)
  - parquet/cy2002_details.parquet               (2002: itemized per-officer salary & allowance breakdown)
  - parquet/annex_agency_acronyms.parquet        (2009-2024: agency <-> acronym + sector lookup)
  - parquet/annex_private_sector.parquet         (2010-2024: private sector representatives & affiliations)
  - parquet/annex_excluded_agencies.parquet      (2010-2024: excluded agencies & summary reasons)
  - parquet/parquet_catalog.json                 (schema, row counts, year coverage, file sizes)
"""

import argparse
import csv
import glob
import json
import os
import re
import time
import unicodedata

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq


MONEY_CLEAN_RE = re.compile(r"[^0-9.\-]")
TIN_RE = re.compile(r"^(.*?)\s*-\s*(\d{3}(?:-\d{3}(?:-\d{3})?)?)\s*$")
TRAILING_DASH_RE = re.compile(r"^(.*?)\s*-\s*$")
MONTHS_RE = re.compile(r"^(.*?)\s*-\s*(\d+(?:\.\d+)?)\s*months?\s*$", re.IGNORECASE)
REGION_RE = re.compile(
    r"^(?:CAR|NCR|ARMM|BARMM|NIR|MIMAROPA|CALABARZON|REGION\s+[IVX0-9A-Z\-]+)$",
    re.IGNORECASE,
)


def parse_money(val):
    """Parse formatted currency strings like '1,234,567.89', '(123.45)', '5 00.00', '' -> float or None."""
    if val is None:
        return None
    s = str(val).strip()
    if not s or s in ("-", "--", "N/A", "None"):
        return None
    neg = False
    if s.startswith("(") and s.endswith(")"):
        neg = True
        s = s[1:-1]
    s = s.replace(" ", "").replace(",", "")
    if not s:
        return None
    try:
        v = float(s)
        return -v if neg else v
    except ValueError:
        cleaned = MONEY_CLEAN_RE.sub("", s)
        try:
            v = float(cleaned)
            return -v if neg else v
        except ValueError:
            return None


def parse_int(val):
    if val is None:
        return None
    s = re.sub(r"[^\d]", "", str(val).strip())
    return int(s) if s else None


def normalize_name(name):
    """Canonical uppercase ASCII-folded name for cross-year person grouping."""
    if not name:
        return ""
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"\s+", " ", s.upper()).strip()
    # Normalize spacing around commas and remove trailing periods on initials
    s = re.sub(r"\s*,\s*", ", ", s)
    return s


def classify_sector(text):
    """
    Map raw COA ALL-CAPS section headings to standardized sector_group names.
    Strict matching prevents individual agency names (e.g. 'Bongao Water District',
    'Department of the Interior and Local Government', 'Central Luzon State University')
    from ever being misclassified as sector headers.
    """
    raw = (text or "").strip()
    if not raw or raw != raw.upper():
        return None
    u = re.sub(r"^[A-Z]\.\s+", "", raw)
    u = re.sub(r"\s+", " ", u).strip()
    if u in (
        "CORPORATE",
        "GOCCS",
        "GOVERNMENT-OWNED AND/OR CONTROLLED CORPORATIONS",
        "GOVERNMENT-OWNED OR -CONTROLLED CORPORATIONS",
        "GOVERNMENT-OWNED OR CONTROLLED CORPORATIONS",
        "GOVERNMENT CORPORATIONS",
    ):
        return "GOCCs"
    if u in ("WATER DISTRICTS", "LOCAL WATER DISTRICTS"):
        return "Water Districts"
    if u in ("NATIONAL", "NGAS", "NATIONAL GOVERNMENT AGENCIES"):
        return "NGAs"
    if u in ("STATE UNIVERSITIES AND COLLEGES", "STATE COLLEGES AND UNIVERSITIES", "SUCS"):
        return "SUCs"
    if u in ("STAND-ALONE AGENCIES", "OTHER STAND-ALONE AGENCIES", "STAND ALONE AGENCIES"):
        return "Stand-Alone Agencies"
    if u in ("LOCAL GOVERNMENT UNITS", "LGUS"):
        return "LGUs"
    if u in ("CONSTITUTIONAL BODIES", "CONSTITUTIONAL OFFICES"):
        return "Constitutional Bodies"
    if u in ("PRIVATE SECTOR", "PRIVATE SECTOR REPRESENTATIVES"):
        return "Private Sector"
    return None


def classify_position_tier(position):
    """Categorize raw position titles into clean analytical leadership tiers."""
    p = (position or "").upper()
    if not p:
        return "Unspecified"
    if any(k in p for k in ("GOVERNOR", "MONETARY BOARD")):
        if "DEPUTY" in p or "ASSISTANT" in p:
            return "Deputy / Assistant Governor"
        return "Governor / Monetary Board"
    if any(k in p for k in ("CHIEF JUSTICE", "ASSOCIATE JUSTICE", "PRESIDING JUSTICE", "JUSTICE")):
        return "Judiciary (Justice)"
    if any(k in p for k in ("OMBUDSMAN", "SOLICITOR GENERAL", "COMMISSIONER")):
        return "Commissioner / Constitutional / Legal Head"
    if "UNDERSECRETARY" in p or "USEC" in p:
        return "Undersecretary"
    if "ASSISTANT SECRETARY" in p or "ASEC" in p:
        return "Assistant Secretary"
    if "SECRETARY" in p and "BOARD" not in p and "BOD" not in p and "BOT" not in p and "CORPORATE" not in p:
        return "Cabinet / Department Secretary"
    if any(k in p for k in ("PRESIDENT", "CHIEF EXECUTIVE", "CEO", "CHANCELLOR", "ADMINISTRATOR", "DIRECTOR GENERAL", "GENERAL MANAGER")):
        if any(k in p for k in ("VICE", "DEPUTY", "ASSISTANT", "SVP", "EVP", "AVP")):
            return "VP / Deputy / Assistant Executive"
        return "President / CEO / GM / Administrator / Head"
    if any(k in p for k in ("CHAIRMAN", "CHAIRPERSON", "CHAIR")) and any(k in p for k in ("BOD", "BOT", "BOR", "BOA", "BOARD")):
        return "Board Chairperson"
    if any(k in p for k in ("BOD", "BOT", "BOR", "BOA", "BOARD MEMBER", "REGENT", "TRUSTEE", "INDEPENDENT DIRECTOR", "DIRECTOR")):
        if "EXECUTIVE DIRECTOR" in p or "MANAGING DIRECTOR" in p or "REGIONAL DIRECTOR" in p or "DIRECTOR IV" in p or "DIRECTOR III" in p:
            return "Executive / Managing / Agency Director"
        return "Board Member / Trustee / Director"
    if any(k in p for k in ("VICE PRESIDENT", "SVP", "EVP", "AVP", "FVP", "DEPUTY", "GROUP HEAD")):
        return "VP / Deputy / Assistant Executive"
    if any(k in p for k in ("MANAGER", "CHIEF", "HEAD", "OFFICER-IN-CHARGE", "OIC", "TREASURER", "CONTROLLER", "COUNSEL")):
        return "Manager / Division Chief / Officer"
    return "Other"


def infer_sector_from_agency_name(name):
    """Fallback sector classification from agency/acronym name when not explicitly joined."""
    s = (name or "").strip()
    u = s.upper()
    if not u:
        return "Unknown"
    if u.endswith(" WD") or "WATER DISTRICT" in u:
        return "Water Districts"
    if any(k in u for k in ("UNIVERSITY", "COLLEGE", "POLYTECHNIC", "INSTITUTE OF TECHNOLOGY", "NORMAL UNIV")):
        return "SUCs"
    if "PRIVATE SECTOR" in u:
        return "Private Sector"
    if any(k in u for k in ("MUNICIPALITY OF", "CITY OF", "PROVINCE OF", "LGU")):
        return "LGUs"
    if any(k in u for k in ("CORPORATION", "BANK", "INSURANCE", "AUTHORITY", "DEVELOPMENT", "GSIS", "SSS", "BSP", "LBP", "DBP", "PDIC", "PAGCOR", "PCSO", "PHIC", "HDMF", "MWSS", "NAPOCOR", "PNOC", "PPA", "BCDA", "SBMA", "CDC", "PEZA", "TIEZA", "CAAP", "MIAA", "PNR", "LRTA")):
        return "GOCCs"
    if any(k in u for k in ("DEPARTMENT OF", "COMMISSION", "OFFICE OF", "BUREAU OF", "SUPREME COURT", "COURT OF", "SANDIGANBAYAN", "SENATE", "HOR", "HOUSE OF REP", "OMBUDSMAN", "OSG", "COA", "CSC", "COMELEC", "DFA", "DOF", "DOH", "DOJ", "DOLE", "DND", "DPWH", "DEPED", "CHED", "DA", "DAR", "DBM", "DENR", "DILG", "DMW", "DOST", "DOT", "DOTR", "DSWD", "DTI", "DICT", "NEDA", "BIR", "BOC", "PNP", "AFP", "PCG", "NLRC")):
        return "NGAs"
    return "Other / Unclassified"


def is_footnote_noise(text):
    raw = (text or "").strip()
    low = raw.lower()
    if not low:
        return True
    if raw[0].islower():
        return True
    return (
        low.startswith("*")
        or low.startswith("by each official")
        or low.startswith("the details of which")
        or low.startswith("which can be found")
        or low.startswith("found in part")
        or "details of salaries and allowances" in low
        or low.startswith("no submitted data")
        or low.startswith("note:")
        or low.startswith("total amount")
        or low.startswith("amounts are")
    )


def load_annex_acronyms(output_csv_root):
    """Load annex_agency_acronyms across all years -> DataFrame + lookup dict (year, acronym_upper) -> (agency, sector)."""
    records = []
    lookup_by_year = {}
    lookup_global = {}

    for year_dir in sorted(glob.glob(os.path.join(output_csv_root, "CY-*"))):
        year = int(os.path.basename(year_dir).split("-")[1])
        files = sorted(glob.glob(os.path.join(year_dir, "*annex_agency_acronyms*.csv")))
        if not files:
            continue
        cur_sector = "GOCCs"
        pending_agency = ""
        for fpath in files:
            with open(fpath, encoding="utf-8-sig") as f:
                rows = list(csv.reader(f))[1:]
            for r in rows:
                if len(r) < 3:
                    continue
                page = parse_int(r[0])
                col1 = r[1].strip()
                col2 = r[2].strip()
                if not col1 and not col2:
                    continue
                # Check sector heading
                sec = classify_sector(col1)
                if sec and not col2:
                    cur_sector = sec
                    pending_agency = ""
                    continue
                if col1 and not col2:
                    # Wrapped agency name continuation
                    clean_c1 = re.sub(r"^\d+\.?\s+", "", col1)
                    if pending_agency:
                        pending_agency = f"{pending_agency} {clean_c1}"
                    else:
                        pending_agency = clean_c1
                    continue
                # Normal agency + acronym row
                clean_agency = re.sub(r"^\d+\.?\s+", "", col1).strip()
                if pending_agency and not re.match(r"^\d+\.?\s+", col1):
                    clean_agency = f"{pending_agency} {clean_agency}".strip()
                pending_agency = ""
                acronym = col2.strip()
                if not clean_agency or not acronym:
                    continue
                records.append(
                    {
                        "year": year,
                        "source_page": page,
                        "sector_group": cur_sector,
                        "agency": clean_agency,
                        "acronym": acronym,
                    }
                )
                key = acronym.upper()
                lookup_by_year[(year, key)] = (clean_agency, cur_sector)
                lookup_global[key] = (clean_agency, cur_sector)

    df = pd.DataFrame(records)
    return df, lookup_by_year, lookup_global


def resolve_acronym(year, acronym, lookup_by_year, lookup_global):
    if not acronym:
        return None, None
    key = acronym.strip().upper()
    if (year, key) in lookup_by_year:
        return lookup_by_year[(year, key)]
    if key in lookup_global:
        return lookup_global[key]
    return acronym.strip(), infer_sector_from_agency_name(acronym)


def load_list_by_agency(output_csv_root):
    """Parse list_by_agency CSVs (2009-2024), forward-filling sector_group, region, and agency."""
    records = []
    for year_dir in sorted(glob.glob(os.path.join(output_csv_root, "CY-*"))):
        year = int(os.path.basename(year_dir).split("-")[1])
        files = sorted(glob.glob(os.path.join(year_dir, "*list_by_agency*.csv")))
        if not files:
            continue
        cur_sector = "GOCCs"
        cur_region = ""
        cur_agency = ""
        last_rec = None

        for fpath in files:
            with open(fpath, encoding="utf-8-sig") as f:
                rows = list(csv.reader(f))[1:]
            for r in rows:
                if len(r) < 4:
                    continue
                page = parse_int(r[0])
                c_name = r[1].strip()
                c_pos = r[2].strip()
                c_amt = r[3].strip()

                if is_footnote_noise(c_name) and not c_pos and not c_amt:
                    continue

                # Check sector header (may appear in c_name OR c_pos when centered!)
                sec = classify_sector(c_name) if not c_amt else None
                if not sec and not c_name and c_pos and not c_amt:
                    sec = classify_sector(c_pos)
                if sec:
                    cur_sector = sec
                    cur_region = ""
                    last_rec = None
                    continue

                # Check region header (CAR, NCR, BARMM, Region I..XIII)
                if c_name and not c_pos and not c_amt and REGION_RE.match(c_name):
                    cur_region = c_name.upper()
                    last_rec = None
                    continue

                # Wrapped position continuation (empty name & empty amount, non-empty position)
                if not c_name and c_pos and not c_amt:
                    if last_rec is not None and not is_footnote_noise(c_pos):
                        last_rec["position"] = f"{last_rec['position']} {c_pos}".strip()
                        last_rec["position_tier"] = classify_position_tier(last_rec["position"])
                    continue

                # Check if this is a data row (has a parseable numeric amount)
                amt_val = parse_money(c_amt)
                if amt_val is not None:
                    rec = {
                        "year": year,
                        "source_page": page,
                        "sector_group": cur_sector,
                        "region": cur_region,
                        "agency": cur_agency or "Unknown",
                        "name": c_name,
                        "name_normalized": normalize_name(c_name),
                        "position": c_pos,
                        "position_tier": classify_position_tier(c_pos),
                        "amount": amt_val,
                    }
                    records.append(rec)
                    last_rec = rec
                    continue

                # No amount: either wrapped name continuation OR new agency heading!
                if c_name and not c_pos and not c_amt:
                    # Single all-caps surname/middle-name word immediately after a person record (e.g. "OMARREMENTERIA")
                    if (
                        last_rec is not None
                        and c_name.isupper()
                        and len(c_name.split()) <= 2
                        and "," not in c_name
                        and not any(k in c_name for k in ("CENTER", "CORPORATION", "AUTHORITY", "BANK", "AGENCY", "OFFICE", "COMMISSION", "DISTRICT", "UNIVERSITY", "COLLEGE", "HOSPITAL", "DEPARTMENT", "INSTITUTE", "BUREAU", "BOARD", "COUNCIL", "FOUNDATION", "ADMINISTRATION", "SYSTEM", "COMPANY"))
                    ):
                        last_rec["name"] = f"{last_rec['name']} {c_name}".strip()
                        last_rec["name_normalized"] = normalize_name(last_rec["name"])
                        continue
                    # Reject rare overflowed person+position+amount lines (e.g. "REYES, HONORIO ... 1,346,454.15")
                    if re.match(r"^[A-ZÑ\-\s]{2,},\s+[A-ZÑ]", c_name) and re.search(r"\d", c_name):
                        continue
                    # Otherwise it's a new agency/department header!
                    if not is_footnote_noise(c_name):
                        cur_agency = c_name
                        last_rec = None

    return pd.DataFrame(records)


def load_officials_ranked(output_csv_root, lookup_by_year, lookup_global):
    """Load list_ranked_highest_to_lowest across ALL 17 years (2002, 2009-2024)."""
    records = []
    for year_dir in sorted(glob.glob(os.path.join(output_csv_root, "CY-*"))):
        year = int(os.path.basename(year_dir).split("-")[1])
        files = sorted(glob.glob(os.path.join(year_dir, "*list_ranked_highest_to_lowest*.csv")))
        if not files:
            continue
        for fpath in files:
            with open(fpath, encoding="utf-8-sig") as f:
                rdr = list(csv.reader(f))
            hdr = rdr[0]
            rows = rdr[1:]
            has_mother = len(hdr) >= 5  # source_page + 4 cols
            last_rec = None
            for r in rows:
                page = parse_int(r[0])
                if has_mother:
                    rank = parse_int(r[1])
                    name = r[2].strip()
                    mother = r[3].strip()
                    amt = parse_money(r[4])
                else:
                    rank = parse_int(r[1])
                    name = r[2].strip()
                    mother = ""
                    amt = parse_money(r[3])

                if amt is None:
                    # Wrapped mother unit or name continuation
                    if last_rec is not None:
                        if name and not mother and not is_footnote_noise(name):
                            last_rec["name"] = f"{last_rec['name']} {name}".strip()
                            last_rec["name_normalized"] = normalize_name(last_rec["name"])
                        elif mother and not name and not is_footnote_noise(mother):
                            last_rec["mother_unit"] = f"{last_rec['mother_unit']} {mother}".strip()
                            ag, sec = resolve_acronym(year, last_rec["mother_unit"], lookup_by_year, lookup_global)
                            last_rec["agency_name"] = ag
                            last_rec["sector_group"] = sec
                    continue

                ag, sec = resolve_acronym(year, mother, lookup_by_year, lookup_global)
                rec = {
                    "year": year,
                    "source_page": page,
                    "rank_no": rank,
                    "name": name,
                    "name_normalized": normalize_name(name),
                    "mother_unit": mother,
                    "agency_name": ag or "",
                    "sector_group": sec or ("Unknown" if not mother else infer_sector_from_agency_name(mother)),
                    "amount": amt,
                }
                records.append(rec)
                last_rec = rec
    return pd.DataFrame(records)


def load_officials_alphabetical(output_csv_root, lookup_by_year, lookup_global):
    """Load list_alphabetical across 2009-2024."""
    records = []
    for year_dir in sorted(glob.glob(os.path.join(output_csv_root, "CY-*"))):
        year = int(os.path.basename(year_dir).split("-")[1])
        files = sorted(glob.glob(os.path.join(year_dir, "*list_alphabetical*.csv")))
        if not files:
            continue
        for fpath in files:
            with open(fpath, encoding="utf-8-sig") as f:
                rows = list(csv.reader(f))[1:]
            last_rec = None
            for r in rows:
                if len(r) < 4:
                    continue
                page = parse_int(r[0])
                name = r[1].strip()
                mother = r[2].strip()
                amt = parse_money(r[3])
                if amt is None:
                    if last_rec is not None:
                        if mother and not name and not is_footnote_noise(mother):
                            last_rec["mother_unit"] = f"{last_rec['mother_unit']} {mother}".strip()
                            ag, sec = resolve_acronym(year, last_rec["mother_unit"], lookup_by_year, lookup_global)
                            last_rec["agency_name"] = ag
                            last_rec["sector_group"] = sec
                        elif name and not mother and not is_footnote_noise(name) and name.isupper():
                            last_rec["name"] = f"{last_rec['name']} {name}".strip()
                            last_rec["name_normalized"] = normalize_name(last_rec["name"])
                    continue
                ag, sec = resolve_acronym(year, mother, lookup_by_year, lookup_global)
                rec = {
                    "year": year,
                    "source_page": page,
                    "name": name,
                    "name_normalized": normalize_name(name),
                    "mother_unit": mother,
                    "agency_name": ag or "",
                    "sector_group": sec or infer_sector_from_agency_name(mother),
                    "amount": amt,
                }
                records.append(rec)
                last_rec = rec
    return pd.DataFrame(records)


def map_detail_columns(headers):
    """Map variable-schema Details column headers (2009:13 cols, 2010/12:10 cols, 2011/13/14:9 cols, 2015-24:12 cols) to canonical keys."""
    col_map = {}
    for idx, h in enumerate(headers):
        u = h.strip().upper()
        if idx == 0:
            col_map["source_page"] = idx
        elif idx == 1:
            col_map["label"] = idx
        elif "BASIC SALARY" in u:
            col_map["basic_salary"] = idx
        elif "PERA" in u or "ADCOM" in u:
            col_map["pera_adcom_honorarium"] = idx
        elif u == "ALLOWANCES":
            col_map["allowances"] = idx
        elif "BONUS" in u:
            col_map["bonus_incentives_benefits"] = idx
        elif u == "OTHERS":
            col_map["others"] = idx
        elif "SUB-TOTAL" in u or "SUBTOTAL" in u:
            col_map["sub_total"] = idx
        elif "PRIOR YEARS" in u:
            col_map["prior_years_adjustment"] = idx
        elif "DISCRETIONARY" in u or "EXTRAORDINARY" in u:
            col_map["discretionary_eme"] = idx
        elif "CONFIDENTIAL" in u or "INTELLEGENCE" in u or "INTELLIGENCE" in u:
            col_map["confidential_intelligence_fund"] = idx
        elif "INDIRECT BENEFITS - PESO" in u:
            col_map["indirect_benefits_peso"] = idx
        elif "INDIRECT BENEFITS - DOLLAR" in u:
            col_map["indirect_benefits_dollar"] = idx
        elif u in ("TOTAL", "GRAND TOTAL", "TOTAL (GROSS OF TAX)"):
            col_map["total_amount"] = idx
        # 2009-specific granular allowance columns
        elif "PER DIEM" in u:
            col_map["per_diem_2009"] = idx
        elif u == "HONORARIUM":
            col_map["honorarium_2009"] = idx
        elif "RATA" in u or "REPRESENTATION" in u:
            col_map["rata_2009"] = idx
        elif "AMELIORATION" in u:
            col_map["amelioration_2009"] = idx
        elif "CLOTHING" in u:
            col_map["clothing_2009"] = idx
        elif "MEDICAL" in u:
            col_map["medical_2009"] = idx
    return col_map


def is_person_summary_label(label, year):
    """Distinguish ALL-CAPS person summary rows from mixed-case position/agency detail rows."""
    if not label:
        return False
    if TIN_RE.match(label):
        return True
    if year >= 2010 and TRAILING_DASH_RE.match(label):
        # e.g. "ABABAO, ANGEL -" (person without TIN)
        core = TRAILING_DASH_RE.match(label).group(1).strip()
        if core and core == core.upper() and "," in core:
            return True
    if MONTHS_RE.match(label):
        return False
    # In 2009 (no TIN/months), person rows are ALL-CAPS with a comma ("ABAD, CLEOFONA C.")
    # while position rows are Title Case ("Board Member, Gonzaga WD")
    letters = [c for c in label if c.isalpha()]
    if not letters:
        return False
    upper_ratio = sum(1 for c in letters if c.isupper()) / len(letters)
    return upper_ratio >= 0.90 and "," in label and not any(
        k in label.upper() for k in (" WD", "MONTHS", "DEPARTMENT OF", "BUREAU OF")
    )


def parse_position_agency_months(label):
    """Parse 'OIC General Manager, Ajuy WD - 12.00 months' -> (position, agency_acronym, months_served)."""
    months = None
    core = label.strip()
    m = MONTHS_RE.match(core)
    if m:
        core = m.group(1).strip()
        try:
            months = float(m.group(2))
        except ValueError:
            months = None
    # Split on LAST comma into (position, agency_acronym)
    if "," in core:
        pos, ag = core.rsplit(",", 1)
        return pos.strip(), ag.strip(), months
    return core, "", months


def load_details_salaries(output_csv_root, lookup_by_year, lookup_global):
    """
    Parse details_salaries_and_allowances (2009-2024) into two clean Parquet tables:
      1. details_person_summary: 1 row per official per year with consolidated pay components + TIN
      2. details_position_breakdown: 1 row per official x position x agency with components + months_served
    """
    NUMERIC_FIELDS = [
        "basic_salary",
        "pera_adcom_honorarium",
        "allowances",
        "bonus_incentives_benefits",
        "others",
        "sub_total",
        "prior_years_adjustment",
        "discretionary_eme",
        "confidential_intelligence_fund",
        "total_amount",
        "indirect_benefits_peso",
        "indirect_benefits_dollar",
        "per_diem_2009",
        "honorarium_2009",
        "rata_2009",
        "amelioration_2009",
        "clothing_2009",
        "medical_2009",
    ]

    person_rows = []
    position_rows = []

    for year_dir in sorted(glob.glob(os.path.join(output_csv_root, "CY-*"))):
        year = int(os.path.basename(year_dir).split("-")[1])
        files = sorted(glob.glob(os.path.join(year_dir, "*details_salaries_and_allowances*.csv")))
        if not files:
            continue
        for fpath in files:
            with open(fpath, encoding="utf-8-sig") as f:
                rdr = list(csv.reader(f))
            col_map = map_detail_columns(rdr[0])
            cur_person = None

            for r in rdr[1:]:
                if len(r) < 3:
                    continue
                page = parse_int(r[0])
                label = r[col_map["label"]].strip()
                if not label or is_footnote_noise(label):
                    continue

                nums = {}
                any_num = False
                for nf in NUMERIC_FIELDS:
                    if nf in col_map and col_map[nf] < len(r):
                        v = parse_money(r[col_map[nf]])
                        nums[nf] = v
                        if v is not None:
                            any_num = True
                    else:
                        nums[nf] = None

                # For 2009, compute rolled-up `allowances` from granular allowance cols if allowances is None
                if year == 2009 and nums["allowances"] is None:
                    a_parts = [
                        nums[k]
                        for k in ("per_diem_2009", "honorarium_2009", "rata_2009", "amelioration_2009", "clothing_2009", "medical_2009")
                        if nums[k] is not None
                    ]
                    if a_parts:
                        nums["allowances"] = round(sum(a_parts), 2)

                if is_person_summary_label(label, year):
                    tin = ""
                    clean_name = label
                    tm = TIN_RE.match(label)
                    if tm:
                        clean_name = tm.group(1).strip()
                        tin = tm.group(2).strip()
                    elif TRAILING_DASH_RE.match(label):
                        clean_name = TRAILING_DASH_RE.match(label).group(1).strip()

                    rec = {
                        "year": year,
                        "source_page": page,
                        "name": clean_name,
                        "name_normalized": normalize_name(clean_name),
                        "tin": tin,
                        "positions_count": 0,
                        **nums,
                    }
                    person_rows.append(rec)
                    cur_person = rec
                else:
                    # Position/Agency breakdown line (or wrapped continuation if no numbers & previous position exists)
                    if not any_num and position_rows and position_rows[-1]["year"] == year and cur_person is not None and position_rows[-1]["name"] == cur_person["name"]:
                        # Could be wrapped continuation of previous position line OR a zero-pay 2009 position
                        if year >= 2010 and not MONTHS_RE.match(label):
                            prev = position_rows[-1]
                            combined = f"{prev['raw_position_label']} {label}".strip()
                            pos, ag_acr, months = parse_position_agency_months(combined)
                            ag_full, sec = resolve_acronym(year, ag_acr, lookup_by_year, lookup_global)
                            prev["raw_position_label"] = combined
                            prev["position"] = pos
                            prev["position_tier"] = classify_position_tier(pos)
                            prev["agency_acronym"] = ag_acr
                            prev["agency_name"] = ag_full or ag_acr
                            prev["sector_group"] = sec or infer_sector_from_agency_name(ag_acr)
                            prev["months_served"] = months
                            continue

                    pos, ag_acr, months = parse_position_agency_months(label)
                    ag_full, sec = resolve_acronym(year, ag_acr, lookup_by_year, lookup_global)
                    if cur_person is not None:
                        cur_person["positions_count"] += 1
                    position_rows.append(
                        {
                            "year": year,
                            "source_page": page,
                            "name": cur_person["name"] if cur_person else "",
                            "name_normalized": cur_person["name_normalized"] if cur_person else "",
                            "tin": cur_person["tin"] if cur_person else "",
                            "raw_position_label": label,
                            "position": pos,
                            "position_tier": classify_position_tier(pos),
                            "agency_acronym": ag_acr,
                            "agency_name": ag_full or ag_acr,
                            "sector_group": sec or infer_sector_from_agency_name(ag_acr),
                            "months_served": months,
                            **nums,
                        }
                    )

    return pd.DataFrame(person_rows), pd.DataFrame(position_rows)


def load_indirect_benefits(output_csv_root, lookup_by_year, lookup_global):
    """Load Part V-A (summary) and Part V-B (details) indirect benefits tables."""
    summary_rows = []
    detail_rows = []

    for year_dir in sorted(glob.glob(os.path.join(output_csv_root, "CY-*"))):
        year = int(os.path.basename(year_dir).split("-")[1])

        # Summary (7 cols)
        for fpath in sorted(glob.glob(os.path.join(year_dir, "*indirect_benefits_summary*.csv"))):
            with open(fpath, encoding="utf-8-sig") as f:
                rows = list(csv.reader(f))[1:]
            for r in rows:
                if len(r) < 8:
                    continue
                total = parse_money(r[7])
                if total is None:
                    continue
                mother = r[3].strip()
                ag, sec = resolve_acronym(year, mother, lookup_by_year, lookup_global)
                summary_rows.append(
                    {
                        "year": year,
                        "source_page": parse_int(r[0]),
                        "rank_no": parse_int(r[1]),
                        "name": r[2].strip(),
                        "name_normalized": normalize_name(r[2]),
                        "mother_unit": mother,
                        "agency_name": ag or mother,
                        "sector_group": sec or infer_sector_from_agency_name(mother),
                        "peso": parse_money(r[4]),
                        "us_dollar": parse_money(r[5]),
                        "converted_amount": parse_money(r[6]),
                        "total_amount": total,
                    }
                )

        # Details (15 or 16 cols depending on year)
        for fpath in sorted(glob.glob(os.path.join(year_dir, "*indirect_benefits_details*.csv"))):
            with open(fpath, encoding="utf-8-sig") as f:
                rdr = list(csv.reader(f))
            hdr = [h.strip().upper() for h in rdr[0]]
            # Map headers flexibly across 2017-2024 schema changes
            def find_col(pred):
                for idx, h in enumerate(hdr):
                    if pred(h):
                        return idx
                return None

            c_pf_p = find_col(lambda h: "PROVIDENT" in h and "PESO" in h)
            c_pf_u = find_col(lambda h: "PROVIDENT" in h and "DOLLAR" in h)
            c_ov_p = find_col(lambda h: "OVERSEAS" in h and "PESO" in h)
            c_ov_u = find_col(lambda h: "OVERSEAS" in h and "DOLLAR" in h)
            c_post = find_col(lambda h: "POST ALLOWANCE" in h)
            c_qtr = find_col(lambda h: "QUARTERS" in h)
            c_sub = find_col(lambda h: "SUBSISTENCE" in h)
            c_oth_p = find_col(lambda h: "OTHER INDIRECT" in h and "PESO" in h)
            c_oth_u = find_col(lambda h: "OTHER INDIRECT" in h and "DOLLAR" in h)
            c_tot_p = find_col(lambda h: h == "TOTAL - PESO")
            c_tot_u = find_col(lambda h: h == "TOTAL - US DOLLAR")
            c_conv = find_col(lambda h: "CONVERTED" in h)
            c_gtot = find_col(lambda h: "GRAND TOTAL" in h)

            def get_m(r, idx):
                return parse_money(r[idx]) if idx is not None and idx < len(r) else None

            for r in rdr[1:]:
                gtot = get_m(r, c_gtot)
                if gtot is None:
                    continue
                mother = r[3].strip() if len(r) > 3 else ""
                ag, sec = resolve_acronym(year, mother, lookup_by_year, lookup_global)
                detail_rows.append(
                    {
                        "year": year,
                        "source_page": parse_int(r[0]),
                        "rank_no": parse_int(r[1]),
                        "name": r[2].strip(),
                        "name_normalized": normalize_name(r[2]),
                        "mother_unit": mother,
                        "agency_name": ag or mother,
                        "sector_group": sec or infer_sector_from_agency_name(mother),
                        "provident_fund_peso": get_m(r, c_pf_p),
                        "provident_fund_usd": get_m(r, c_pf_u),
                        "overseas_allowance_peso": get_m(r, c_ov_p),
                        "overseas_allowance_usd": get_m(r, c_ov_u),
                        "post_allowance_usd": get_m(r, c_post),
                        "quarters_allowance_usd": get_m(r, c_qtr),
                        "subsistence_allowance_usd": get_m(r, c_sub),
                        "other_indirect_peso": get_m(r, c_oth_p),
                        "other_indirect_usd": get_m(r, c_oth_u),
                        "total_peso": get_m(r, c_tot_p),
                        "total_usd": get_m(r, c_tot_u),
                        "converted_amount": get_m(r, c_conv),
                        "grand_total": gtot,
                    }
                )

    return pd.DataFrame(summary_rows), pd.DataFrame(detail_rows)


def load_cy2002_details(output_csv_root):
    fpath_list = glob.glob(os.path.join(output_csv_root, "CY-2002", "*details_itemized_2002*.csv"))
    if not fpath_list:
        return pd.DataFrame()
    records = []
    with open(fpath_list[0], encoding="utf-8-sig") as f:
        rows = list(csv.reader(f))[1:]
    for r in rows:
        if len(r) < 7:
            continue
        pos_ag = r[3].strip()
        pos, ag = (pos_ag.split(",", 1) if "," in pos_ag else (pos_ag, ""))
        records.append(
            {
                "year": 2002,
                "source_page": parse_int(r[0]),
                "item_no": parse_int(r[1]),
                "name": r[2].strip(),
                "name_normalized": normalize_name(r[2]),
                "position_agency_raw": pos_ag,
                "position": pos.strip(),
                "position_tier": classify_position_tier(pos.strip()),
                "agency": ag.strip(),
                "sector_group": infer_sector_from_agency_name(ag.strip()),
                "particulars": r[4].strip(),
                "sub_amount": parse_money(r[5]),
                "amount": parse_money(r[6]),
            }
        )
    return pd.DataFrame(records)


def load_annex_private_sector(output_csv_root, lookup_by_year, lookup_global):
    records = []
    for year_dir in sorted(glob.glob(os.path.join(output_csv_root, "CY-*"))):
        year = int(os.path.basename(year_dir).split("-")[1])
        files = sorted(glob.glob(os.path.join(year_dir, "*annex_private_sector*.csv")))
        for fpath in files:
            with open(fpath, encoding="utf-8-sig") as f:
                rows = list(csv.reader(f))[1:]
            cur_name = ""
            for r in rows:
                if len(r) < 3:
                    continue
                page = parse_int(r[0])
                c1 = r[1].strip()
                c2 = r[2].strip()
                if not c1 and not c2:
                    continue
                if re.match(r"^\d+\.?\s+", c1) and not c2:
                    cur_name = re.sub(r"^\d+\.?\s+", "", c1).strip()
                    continue
                if c2:
                    ag, sec = resolve_acronym(year, c2, lookup_by_year, lookup_global)
                    records.append(
                        {
                            "year": year,
                            "source_page": page,
                            "name": cur_name or c1,
                            "name_normalized": normalize_name(cur_name or c1),
                            "designation": c1 if cur_name else "",
                            "affiliation": c2,
                            "agency_name": ag or c2,
                            "sector_group": sec or infer_sector_from_agency_name(c2),
                        }
                    )
                elif c1.isupper() and "," in c1:
                    cur_name = c1
    return pd.DataFrame(records)


def load_annex_excluded(output_csv_root):
    records = []
    for year_dir in sorted(glob.glob(os.path.join(output_csv_root, "CY-*"))):
        year = int(os.path.basename(year_dir).split("-")[1])
        files = sorted(glob.glob(os.path.join(year_dir, "*excluded_agencies*.csv")))
        for fpath in files:
            with open(fpath, encoding="utf-8-sig") as f:
                rdr = list(csv.reader(f))
            hdr = rdr[0]
            kind = "summary_counts" if any("no. of" in h.lower() for h in hdr) else "agency_list"
            for r in rdr[1:]:
                if len(r) < 3:
                    continue
                records.append(
                    {
                        "year": year,
                        "source_page": parse_int(r[0]),
                        "table_kind": kind,
                        "agency_or_reason": r[1].strip(),
                        "reason_or_count": " ".join(x.strip() for x in r[2:] if x.strip()),
                    }
                )
    return pd.DataFrame(records)


def save_parquet(df, out_path):
    table = pa.Table.from_pandas(df, preserve_index=False)
    pq.write_table(table, out_path, compression="snappy")
    size_mb = round(os.path.getsize(out_path) / (1024 * 1024), 2)
    years = sorted(int(y) for y in df["year"].dropna().unique()) if "year" in df.columns and len(df) else []
    print(
        f"  Wrote {os.path.basename(out_path):42s} | {len(df):7,d} rows | {len(df.columns):2d} cols | "
        f"{size_mb:5.2f} MB | years={years[0] if years else '-'}..{years[-1] if years else '-'} ({len(years)})",
        flush=True,
    )
    return {
        "file": os.path.basename(out_path),
        "rows": int(len(df)),
        "columns": list(df.columns),
        "dtypes": {c: str(df[c].dtype) for c in df.columns},
        "size_mb": size_mb,
        "years": years,
    }


def main():
    parser = argparse.ArgumentParser(description="Build typed Parquet datasets from extracted COA ROSA CSVs.")
    parser.add_argument("--csv-dir", default="./output_csv", help="Root directory containing CY-*/ CSV folders")
    parser.add_argument("--parquet-dir", default="./parquet", help="Output directory for Parquet files")
    args = parser.parse_args()

    t0 = time.time()
    os.makedirs(args.parquet_dir, exist_ok=True)
    print(f"Building Parquet datasets from {args.csv_dir} -> {args.parquet_dir}\n", flush=True)

    catalog = {}

    df_acr, lookup_by_year, lookup_global = load_annex_acronyms(args.csv_dir)
    catalog["annex_agency_acronyms"] = save_parquet(df_acr, os.path.join(args.parquet_dir, "annex_agency_acronyms.parquet"))

    df_by_agency = load_list_by_agency(args.csv_dir)
    catalog["salaries_by_agency"] = save_parquet(df_by_agency, os.path.join(args.parquet_dir, "salaries_by_agency.parquet"))

    df_ranked = load_officials_ranked(args.csv_dir, lookup_by_year, lookup_global)
    catalog["officials_ranked"] = save_parquet(df_ranked, os.path.join(args.parquet_dir, "officials_ranked.parquet"))

    df_alpha = load_officials_alphabetical(args.csv_dir, lookup_by_year, lookup_global)
    catalog["officials_alphabetical"] = save_parquet(df_alpha, os.path.join(args.parquet_dir, "officials_alphabetical.parquet"))

    df_det_person, df_det_pos = load_details_salaries(args.csv_dir, lookup_by_year, lookup_global)
    catalog["details_person_summary"] = save_parquet(df_det_person, os.path.join(args.parquet_dir, "details_person_summary.parquet"))
    catalog["details_position_breakdown"] = save_parquet(df_det_pos, os.path.join(args.parquet_dir, "details_position_breakdown.parquet"))

    df_ib_sum, df_ib_det = load_indirect_benefits(args.csv_dir, lookup_by_year, lookup_global)
    catalog["indirect_benefits_summary"] = save_parquet(df_ib_sum, os.path.join(args.parquet_dir, "indirect_benefits_summary.parquet"))
    catalog["indirect_benefits_details"] = save_parquet(df_ib_det, os.path.join(args.parquet_dir, "indirect_benefits_details.parquet"))

    df_2002 = load_cy2002_details(args.csv_dir)
    catalog["cy2002_details"] = save_parquet(df_2002, os.path.join(args.parquet_dir, "cy2002_details.parquet"))

    df_priv = load_annex_private_sector(args.csv_dir, lookup_by_year, lookup_global)
    catalog["annex_private_sector"] = save_parquet(df_priv, os.path.join(args.parquet_dir, "annex_private_sector.parquet"))

    df_excl = load_annex_excluded(args.csv_dir)
    catalog["annex_excluded_agencies"] = save_parquet(df_excl, os.path.join(args.parquet_dir, "annex_excluded_agencies.parquet"))

    cat_path = os.path.join(args.parquet_dir, "parquet_catalog.json")
    with open(cat_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "elapsed_seconds": round(time.time() - t0, 2),
                "total_parquet_files": len(catalog),
                "total_rows": sum(v["rows"] for v in catalog.values()),
                "datasets": catalog,
            },
            f,
            indent=2,
        )

    print(
        f"\nDONE! Built {len(catalog)} Parquet datasets ({sum(v['rows'] for v in catalog.values()):,} total rows) "
        f"in {time.time() - t0:.1f}s.",
        flush=True,
    )


if __name__ == "__main__":
    main()
