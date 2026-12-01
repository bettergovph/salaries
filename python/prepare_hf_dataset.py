#!/usr/bin/env python3
"""
Prepare the normalized COA ROSA Parquet dataset for HuggingFace Hub
(`bettergovph/coa-salaries`).

Produces a self-contained staging folder (`python/hf_staging/`) containing:
  - data/<table_name>.parquet  (all 11 normalized Parquet tables, Snappy-compressed,
                                with the `tin` column dropped for privacy)
  - manifest.json              (file sizes, SHA-256 checksums, row counts, schemas, years)
  - README.md                  (HuggingFace Dataset Card with YAML multi-config viewer spec)

Usage:
  uv run --with pandas --with pyarrow python3 python/prepare_hf_dataset.py
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import unicodedata
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq


REPO_ID = "bettergovph/coa-salaries"

# Strict order for configs & documentation (salaries_by_agency is default)
TABLE_SPECS = [
    (
        "salaries_by_agency",
        "Part II — Salaries and Allowances by Agency (per official × agency × position, with sector & region)",
        True,
    ),
    (
        "officials_ranked",
        "Part IV — Consolidated Official Totals Ranked Highest to Lowest (1 row per official per year; includes CY 2002)",
        False,
    ),
    (
        "officials_alphabetical",
        "Part III — Consolidated Official Totals Alphabetical",
        False,
    ),
    (
        "details_person_summary",
        "Part VI — Per-Official Itemized Direct Compensation Summary (Basic, PERA, Allowances, Bonuses, EME, CIF, Indirect Benefits; TIN omitted)",
        False,
    ),
    (
        "details_position_breakdown",
        "Part VI — Per-Position Itemized Compensation Breakdown (with agency acronym & months served; TIN omitted)",
        False,
    ),
    (
        "indirect_benefits_summary",
        "Part V-A — Indirect Benefits Summary (PHP Provident Fund & USD Foreign Service Allowances, 2015–present)",
        False,
    ),
    (
        "indirect_benefits_details",
        "Part V-B — Itemized Indirect Benefits by Allowance Type (2017–present)",
        False,
    ),
    (
        "cy2002_details",
        "CY 2002 — Itemized Compensation Details by Particular (2002 format)",
        False,
    ),
    (
        "annex_agency_acronyms",
        "Annex — Official Agency Acronym & Sector Lookup Table",
        False,
    ),
    (
        "annex_private_sector",
        "Annex — Private Sector Representatives Sitting on Government Governing Boards",
        False,
    ),
    (
        "annex_excluded_agencies",
        "Annex — Agencies Excluded from Reporting & Summary Reasons",
        False,
    ),
]

# Regexes to strip malformed/embedded/truncated TINs printed by COA inside name strings
EMBEDDED_TIN_PATTERNS = [
    # e.g. "BAYLON, SOFIA H. - 070-155-865-30", "BALITA, EDGARDO R. - 157-820.747",
    # "PAGUIO, ALEX C. - 104-020722", "URSOLINO, IDIOSA B. - 131464777", "ARNUCO, ... - 922"
    re.compile(r"\s+[-–—]\s*\d[\w.\-–—\/\s`']*$"),
    # Full/near-full hyphenated TIN anywhere in name (e.g. "AGBAYANI, VERGILIO 117-269-302 - PEDELIN")
    re.compile(r"\s*-?\s*\b\d{3}-\d{3}-\d{2,4}(?:-\d{1,5})?\b"),
    # Trailing bare dash left behind after stripping
    re.compile(r"\s+-\s*$"),
]

# Post-sanitization leak assertions (must match 0 rows across all 11 tables)
TIN_FULL_RE = re.compile(r"\b\d{3}-\d{3}-\d{2,4}\b")
TIN_DIGITS_RE = re.compile(r"\b\d{6,}\b")
TIN_TRAIL_RE = re.compile(r"\s+-\s*\d")


def normalize_name(name: str) -> str:
    if not name:
        return ""
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"\s+", " ", s.upper()).strip()
    s = re.sub(r"\s*,\s*", ", ", s)
    return s


def strip_embedded_tin(val):
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return val
    s = str(val)
    for pat in EMBEDDED_TIN_PATTERNS:
        s = pat.sub("", s)
    return s.strip()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def format_years_range(years: list[int]) -> str:
    if not years:
        return "—"
    if len(years) == 1:
        return str(years[0])
    # Group contiguous ranges, e.g. [2002, 2009..2024] -> "2002, 2009–2024"
    ranges = []
    start = prev = years[0]
    for y in years[1:]:
        if y == prev + 1:
            prev = y
        else:
            ranges.append(f"{start}" if start == prev else f"{start}–{prev}")
            start = prev = y
    ranges.append(f"{start}" if start == prev else f"{start}–{prev}")
    return ", ".join(ranges)


def build_readme(manifest: dict, yearly_stats: list[dict], dropped_tin_rows: dict) -> str:
    configs_lines = []
    for name, _desc, is_default in TABLE_SPECS:
        configs_lines.append(f"- config_name: {name}")
        if is_default:
            configs_lines.append("  default: true")
        configs_lines.append(f"  data_files: data/{name}.parquet")
    configs_yaml = "\n".join(configs_lines)

    table_rows = []
    for entry in manifest["files"]:
        if not entry["path"].endswith(".parquet"):
            continue
        name = entry["dataset"]
        desc = entry["description"]
        rows = f"{entry['rows']:,}"
        cols = entry["columns_count"]
        mb = f"{entry['size_bytes'] / (1024 * 1024):.2f} MB"
        yrs = format_years_range(entry["years"])
        default_tag = " *(default)*" if entry.get("default") else ""
        table_rows.append(
            f"| `{name}`{default_tag} | `data/{name}.parquet` | {rows} | {cols} | {yrs} | {mb} | {desc} |"
        )
    tables_md = "\n".join(table_rows)

    yearly_rows_md = []
    for y in yearly_stats:
        ag_str = f"{y['agencies']:,}" if y["agencies"] is not None else "—"
        cif_str = f"₱{y['cif']:,.2f}" if y["cif"] and y["cif"] > 0 else "—"
        ib_str = f"₱{y['ib_total']:,.2f}" if y["ib_total"] and y["ib_total"] > 0 else "—"
        yearly_rows_md.append(
            f"| {y['year']} | {y['officials']:,} | {ag_str} | ₱{y['total']:,.2f} | {cif_str} | {ib_str} |"
        )
    yearly_table_md = "\n".join(yearly_rows_md)

    total_rows = manifest["total_rows"]
    total_mb = manifest["total_parquet_bytes"] / (1024 * 1024)
    latest_yr = max(y["year"] for y in yearly_stats)
    num_editions = len(yearly_stats)
    by_ds = {e["dataset"]: e["rows"] for e in manifest["files"]}

    return f"""---
license: cc0-1.0
language:
- en
pretty_name: Philippine Commission on Audit (COA) Report on Salaries and Allowances (ROSA), CY 2002 & 2009–{latest_yr}
tags:
- government
- philippines
- public-finance
- salaries
- compensation
- coa
- civic-tech
- open-data
- bettergovph
size_categories:
- 100K<n<1M
configs:
{configs_yaml}
---

# Philippine Government Officials' Salaries — COA Report on Salaries and Allowances (ROSA), CY 2002 & 2009–{latest_yr}

Normalized, strongly typed Apache Parquet tables extracted from **{num_editions} annual editions** of the Philippine Commission on Audit (COA) **Report on Salaries and Allowances (ROSA)** covering Calendar Year **2002** and **2009–{latest_yr}** (**{total_rows:,} total rows** across **11 normalized tables**, {total_mb:.2f} MB compressed).

- **Interactive Web Explorer:** [https://salaries.bettergov.ph](https://salaries.bettergov.ph)
- **Public REST API & MCP Server:** [https://salaries.bettergov.ph/docs](https://salaries.bettergov.ph/docs)
- **Raw Official COA PDFs ({num_editions} PDFs):** [https://salaries-assets.bettergov.ph](https://salaries-assets.bettergov.ph)
- **Open-Source Extraction Pipeline & Web Code:** [https://github.com/bettergovph/salaries](https://github.com/bettergovph/salaries)

> **Independent and unofficial.** This dataset is maintained by [BetterGov.ph](https://bettergov.ph) as an independent civic open-data extraction from COA's published ROSA PDFs. It is not affiliated with or endorsed by the Commission on Audit. Where COA issued errata outside these {num_editions} PDFs, the official COA publication governs. Inclusion of any official, agency, EME expenditure, CIF allocation, or multi-board appointment does not imply irregularity.

## Scope — Senior Officials & Board Members Only

COA's Report on Salaries and Allowances (ROSA) reports gross-of-tax compensation primarily for **principal officers, department/agency executives, and governing board members** across National Government Agencies (NGAs), Government-Owned or Controlled Corporations (GOCCs), Water Districts, State Universities and Colleges (SUCs), and Constitutional Commissions. It does **not** include rank-and-file civil servants or general government personnel.

All monetary columns are in exact **Philippine Pesos (PHP)**, gross of tax, unless explicitly suffixed with `_usd` or `_dollar` (US Dollars for DFA foreign service allowances).

## Normalized Tables (`configs`)

This repository contains **only the normalized Parquet layer** (no raw PDFs or intermediate per-year CSVs). Each table is registered as a named HuggingFace dataset config so it can be inspected directly in the Dataset Viewer or loaded with `datasets`:

| Config | File | Rows | Cols | Years | Size | Description |
| --- | --- | ---: | ---: | --- | ---: | --- |
{tables_md}

A full machine-readable index with SHA-256 checksums, column names, and dtypes is included in `manifest.json`.

## Left Out for Privacy: Tax Identification Numbers (`tin`)

COA's CY 2010–2014 and CY 2025 Part VI Details PDFs printed officials' 9-digit Tax Identification Numbers (TIN) alongside their names. To avoid republishing personal tax identifiers in a public analytical dataset:

- The `tin` column has been **dropped** from `details_person_summary` ({dropped_tin_rows['details_person_summary']:,} non-empty values omitted) and `details_position_breakdown` ({dropped_tin_rows['details_position_breakdown']:,} non-empty values omitted).
- All full and wrapped/truncated TIN suffixes printed next to official names were stripped during normalization, and every string column across all 11 tables is verified to contain zero TIN patterns prior to release.
- Every other column and row from COA's published tables is preserved verbatim.

## Quick Start

### Python (`datasets`)

```python
from datasets import load_dataset

# Load the default table (salaries_by_agency: {by_ds['salaries_by_agency']:,} rows, 2009–{latest_yr})
ds = load_dataset("bettergovph/coa-salaries")

# Or load any specific normalized table by config name
ranked = load_dataset("bettergovph/coa-salaries", "officials_ranked")
itemized = load_dataset("bettergovph/coa-salaries", "details_person_summary")
indirect = load_dataset("bettergovph/coa-salaries", "indirect_benefits_summary")
```

### DuckDB (zero-download SQL directly over HuggingFace Hub)

```sql
SELECT year, COUNT(*) AS officials, ROUND(SUM(amount), 2) AS total_php
FROM 'hf://datasets/bettergovph/coa-salaries/data/officials_ranked.parquet'
GROUP BY year
ORDER BY year;
```

### Pandas / PyArrow

```python
import pandas as pd

df = pd.read_parquet("hf://datasets/bettergovph/coa-salaries/data/details_person_summary.parquet")
print(df.head())
```

## Coverage by Year

Totals below are from `officials_ranked` (consolidated direct pay per official per year), `salaries_by_agency` (distinct agencies), `details_person_summary` (Confidential & Intelligence Fund in CY 2010 & 2012), and `indirect_benefits_summary` (Part V-A indirect benefits, 2015–{latest_yr}):

| Year | Officials (`officials_ranked`) | Agencies (`salaries_by_agency`) | Total Direct Pay (PHP) | CIF (PHP) | Indirect Benefits (PHP) |
| ---: | ---: | ---: | ---: | ---: | ---: |
{yearly_table_md}

## Before You Compare Years — Known COA Source Quirks

- **CY 2003–2008 are not published online by COA:** Only CY 2002 and CY 2009–{latest_yr} are available from COA's ROSA archive. Note that CY 2002 publishes Ranked Totals (`officials_ranked`) and Itemized Details (`cy2002_details`) only, with no Part II agency grouping.
- **Unique officials vs. agency-role rows:** Officials sitting on multiple governing boards appear once per agency in `salaries_by_agency` ({by_ds['salaries_by_agency']:,} role records) and `details_position_breakdown` ({by_ds['details_position_breakdown']:,} position rows), and once as a consolidated person per year in `officials_ranked` ({by_ds['officials_ranked']:,} rows) and `details_person_summary` ({by_ds['details_person_summary']:,} rows). Do not sum `salaries_by_agency` and `officials_ranked` together.
- **Zero-pay (`₱0.00`) records:** Represent non-compensated or ex-officio board seats explicitly reported by COA.
- **CY 2010 & CY 2012 Confidential & Intelligence Fund (CIF) column:** Only CY 2010 and CY 2012 Part VI Details include a `CONFIDENTIAL/ INTELLEGENCE FUND` column (`confidential_intelligence_fund`), totalling ₱420.68M across 36 officials in CY 2010 (including PAGCOR Chairman Efraim C. Genuino's ₱283.25M CIF out of ₱287.46M total on p. 582 of `CY-2010.pdf`) and ₱2.52M across 9 officials in CY 2012.
- **CY 2009 granular allowances:** CY 2009 broke allowances into 6 sub-columns (`per_diem_2009`, `honorarium_2009`, `rata_2009`, `amelioration_2009`, `clothing_2009`, `medical_2009`). Those raw columns are preserved in `details_person_summary` / `details_position_breakdown` and also rolled up into `allowances` for cross-year comparability.
- **CY 2022 & CY 2023 Part V-B Indirect Benefits PDF column omission:** COA's printed Part V-B table (`indirect_benefits_details`) mislabeled the USD overseas allowance column as Peso in 2022–2023, omitting ~₱349M–₱372M of USD overseas allowances that remain intact in Part V-A (`indirect_benefits_summary`). Use `indirect_benefits_summary` for authoritative annual Indirect Benefits totals.
- **Pre-2012 cross-part variances:** Before COA adopted `ROSAS-WEB` in CY 2012, minor variances (0.20%–4.81%) exist inside COA's own printed PDFs between Part II, Part IV, and Part VI. From CY 2012–{latest_yr}, all parts reconcile within 0.00%–0.02%.

## License & Attribution

- **Source Data:** Public domain government records published by the Commission on Audit (COA) of the Republic of the Philippines (under Republic Act No. 8293, Section 176 — no copyright subsists in works of the Government of the Philippines).
- **Normalized Dataset Compilation:** Dedicated to the public domain under **CC0 1.0 Universal (`cc0-1.0`)** by [BetterGov.ph](https://bettergov.ph).
"""


def main():
    parser = argparse.ArgumentParser(description="Prepare normalized COA ROSA dataset for HuggingFace Hub.")
    parser.add_argument("--parquet-dir", default="python/parquet", help="Source parquet directory")
    parser.add_argument("--out-dir", default="python/hf_staging", help="Staging output directory")
    args = parser.parse_args()

    parquet_dir = Path(args.parquet_dir).resolve()
    out_dir = Path(args.out_dir).resolve()
    data_dir = out_dir / "data"

    if out_dir.exists():
        shutil.rmtree(out_dir)
    data_dir.mkdir(parents=True, exist_ok=True)

    print(f"Preparing HuggingFace staging directory: {out_dir}\n")

    manifest_files = []
    total_rows = 0
    total_parquet_bytes = 0
    dropped_tin_rows = {}
    scrubbed_name_tins = {}
    dfs_for_stats = {}

    for table_name, description, is_default in TABLE_SPECS:
        src_path = parquet_dir / f"{table_name}.parquet"
        if not src_path.exists():
            raise FileNotFoundError(f"Missing expected Parquet file: {src_path}")

        df = pd.read_parquet(src_path)

        # 1. Drop `tin` column for privacy
        if "tin" in df.columns:
            non_empty = int(df["tin"].fillna("").astype(str).str.strip().ne("").sum())
            dropped_tin_rows[table_name] = non_empty
            df = df.drop(columns=["tin"])
            print(f"  [PRIVACY] Dropped `tin` column from {table_name} ({non_empty:,} non-empty values omitted)")

        # 2. Strip any malformed/embedded/truncated TIN suffixes from `name` & recompute `name_normalized`
        if "name" in df.columns:
            orig_names = df["name"].fillna("").astype(str)
            cleaned_names = orig_names.map(strip_embedded_tin)
            changed_mask = orig_names != cleaned_names
            changed_cnt = int(changed_mask.sum())
            if changed_cnt > 0:
                df.loc[changed_mask, "name"] = cleaned_names[changed_mask]
                if "name_normalized" in df.columns:
                    df.loc[changed_mask, "name_normalized"] = cleaned_names[changed_mask].map(normalize_name)
                scrubbed_name_tins[table_name] = changed_cnt
                print(f"  [PRIVACY] Scrubbed embedded/truncated TINs from {changed_cnt:,} name rows in {table_name}")

        assert "tin" not in df.columns, f"`tin` column still present in {table_name}!"

        # 3. Strict post-sanitization audit across ALL string/object columns
        for col in df.select_dtypes(include=["object", "string"]).columns:
            s = df[col].dropna().astype(str)
            full_hits = s[s.str.contains(TIN_FULL_RE, regex=True)]
            if len(full_hits) > 0:
                raise RuntimeError(
                    f"TIN pattern leak detected in {table_name}.{col}: {len(full_hits)} rows! Examples: {full_hits.head(5).tolist()}"
                )
            if col in ("name", "name_normalized"):
                digit_hits = s[s.str.contains(TIN_DIGITS_RE, regex=True)]
                if len(digit_hits) > 0:
                    raise RuntimeError(
                        f"Long numeric TIN leak detected in {table_name}.{col}: {len(digit_hits)} rows! Examples: {digit_hits.head(5).tolist()}"
                    )
                trail_hits = s[s.str.contains(TIN_TRAIL_RE, regex=True)]
                if len(trail_hits) > 0:
                    raise RuntimeError(
                        f"Trailing truncated-TIN leak detected in {table_name}.{col}: {len(trail_hits)} rows! Examples: {trail_hits.head(5).tolist()}"
                    )

        dst_path = data_dir / f"{table_name}.parquet"
        table = pa.Table.from_pandas(df, preserve_index=False)
        pq.write_table(table, dst_path, compression="snappy")

        size_bytes = dst_path.stat().st_size
        checksum = sha256_file(dst_path)
        years = sorted(int(y) for y in df["year"].dropna().unique()) if "year" in df.columns else []

        total_rows += len(df)
        total_parquet_bytes += size_bytes

        if table_name in ("officials_ranked", "salaries_by_agency", "details_person_summary", "indirect_benefits_summary"):
            dfs_for_stats[table_name] = df

        manifest_files.append(
            {
                "dataset": table_name,
                "path": f"data/{table_name}.parquet",
                "default": is_default,
                "description": description,
                "rows": int(len(df)),
                "columns_count": int(len(df.columns)),
                "columns": list(df.columns),
                "dtypes": {c: str(dt) for c, dt in df.dtypes.items()},
                "years": years,
                "size_bytes": int(size_bytes),
                "sha256": checksum,
            }
        )
        print(
            f"  Staged data/{table_name + '.parquet':36s} | {len(df):7,d} rows | {len(df.columns):2d} cols | {size_bytes / (1024 * 1024):5.2f} MB | years={format_years_range(years)}"
        )

    # Compute exact yearly coverage stats for README
    rk = dfs_for_stats["officials_ranked"]
    ag = dfs_for_stats["salaries_by_agency"]
    det = dfs_for_stats["details_person_summary"]
    ib = dfs_for_stats["indirect_benefits_summary"]

    ag_counts = ag.groupby("year")["agency"].nunique().to_dict()
    cif_sums = det.groupby("year")["confidential_intelligence_fund"].sum().to_dict()
    ib_sums = ib.groupby("year")["total_amount"].sum().to_dict()

    yearly_stats = []
    for yr, grp in rk.groupby("year"):
        y = int(yr)
        yearly_stats.append(
            {
                "year": y,
                "officials": int(len(grp)),
                "agencies": int(ag_counts[y]) if y in ag_counts else None,
                "total": round(float(grp["amount"].fillna(0).sum()), 2),
                "cif": round(float(cif_sums.get(y, 0.0)), 2),
                "ib_total": round(float(ib_sums.get(y, 0.0)), 2),
            }
        )

    manifest = {
        "repo_id": REPO_ID,
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "license": "cc0-1.0",
        "layer": "normalized",
        "years_covered": sorted(int(y["year"]) for y in yearly_stats),
        "privacy_redactions": {
            "dropped_columns": ["tin"],
            "tables_affected": dropped_tin_rows,
            "scrubbed_embedded_name_tins": scrubbed_name_tins,
            "note": "Tax Identification Numbers published by COA in CY 2010–2014 PDFs (including malformed/truncated TIN suffixes embedded in name strings) were dropped/scrubbed for privacy.",
        },
        "total_tables": len(manifest_files),
        "total_rows": int(total_rows),
        "total_parquet_bytes": int(total_parquet_bytes),
        "files": manifest_files,
    }

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    readme_path = out_dir / "README.md"
    readme_text = build_readme(manifest, yearly_stats, dropped_tin_rows)
    readme_path.write_text(readme_text, encoding="utf-8")

    print(f"\n  Wrote manifest.json ({manifest_path.stat().st_size:,} bytes)")
    print(f"  Wrote README.md     ({readme_path.stat().st_size:,} bytes)")
    print(f"\nDONE! Verified zero TIN leaks across all {len(manifest_files)} normalized Parquet tables ({total_rows:,} rows, {total_parquet_bytes / (1024 * 1024):.2f} MB).")


if __name__ == "__main__":
    main()
