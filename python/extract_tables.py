#!/usr/bin/env python3
"""
Adaptive PDF Table Extractor for COA Report on Salaries and Allowances (ROSA).

Extracts all tabular data from each PDF in `inputs/` into per-year directories
under `output_csv/<PDF_STEM>/`, preserving each table's native column structure.

Handles:
- Drawn header-box tables with borderless data rows (CY-2009 Details, CY-2010..CY-2024)
- Full-grid summary tables (Part I Introduction, Exclusion summaries)
- Borderless tabular sections (CY-2002 Ranked, CY-2009 Parts II-IV & Annexes,
  CY-2011 Ranked & Annexes, CY-2017..CY-2024 Annexes)
- CY-2002 itemized Details breakdown
- CY-2020 & CY-2021 Type3 fonts lacking /ToUnicode maps (via type3_decoder.py)
- High-curve decorative pages that otherwise stall pdfplumber
"""

import argparse
import csv
import glob
import json
import os
import re
import time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor

import pdfplumber

from type3_decoder import install_type3_decoder

# Install Type3 decoder at module import time (works in worker processes too)
install_type3_decoder()

MONEY_RE = re.compile(r"^(?:-?[\d,]+(?:\.\d{2})?|\([\d,]+(?:\.\d{2})?\)|-+)$")
PURE_INT_RE = re.compile(r"^\d+\.?$")
PAGE_NUM_RE = re.compile(r"^(?:page\s*)?\d+(?:\s*of\s*\d+)?$", re.IGNORECASE)
ITEM_START_RE = re.compile(r"^(\d+)\.\s*(.*)$")


def norm_ws(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip())


def dedupe_faux_bold(text: str) -> str:
    """Collapse obvious 2x-4x faux-bold repeated characters in titles/headers if present."""
    if not text or len(text) < 8:
        return text
    # Check if every pair/quad of chars is identical (e.g. "TTaabbllee")
    for k in (4, 3, 2):
        if len(text) >= k * 4 and len(text) % k == 0:
            if all(text[i : i + k] == text[i] * k for i in range(0, len(text), k)):
                return text[::k]
    return text


def flatten_header_rows(rows):
    """Flatten 1-to-3 row merged table headers into clean column names."""
    if not rows:
        return []
    ncols = len(rows[0])
    if len(rows) == 1:
        return [dedupe_faux_bold(norm_ws(c)) for c in rows[0]]

    # Forward-fill top row (merged super-headers like INDIRECT BENEFITS, PROVIDENT FUND)
    top = []
    last = ""
    for c in rows[0]:
        val = dedupe_faux_bold(norm_ws(c))
        if val:
            last = val
        top.append(last)

    # Merge any subsequent header rows
    headers = []
    for j in range(ncols):
        parts = []
        if top[j]:
            parts.append(top[j])
        for r in rows[1:]:
            if j < len(r):
                sub = dedupe_faux_bold(norm_ws(r[j]))
                if sub and (not parts or sub.lower() != parts[-1].lower()):
                    parts.append(sub)
        headers.append(" - ".join(parts) if parts else f"Col_{j+1}")
    return headers


def normalize_schema_key(headers):
    """Canonical schema signature for merging consecutive pages of the same table."""
    cleaned = []
    for h in headers:
        s = norm_ws(h).lower()
        # Normalize minor punctuation/spacing variances across pages
        s = re.sub(r"\s*-\s*", " - ", s)
        s = re.sub(r"\s*/\s*", "/", s)
        s = s.replace("affilitation", "affiliation")
        cleaned.append(s)
    return tuple(cleaned)


def slugify_table_name(headers, fallback="table"):
    """Create a human-readable, filesystem-safe filename stem from table headers."""
    joined = " | ".join(h.lower() for h in headers)
    if "basic salary" in joined and ("allowances" in joined or "sub-total" in joined or "per diem" in joined):
        return "details_salaries_and_allowances"
    if "provident fund" in joined or "quarters allowance" in joined:
        return "indirect_benefits_details"
    if "converted" in joined and ("peso" in joined or "dollar" in joined):
        return "indirect_benefits_summary"
    if "particulars" in joined and "sub-amount" in joined:
        return "details_itemized_2002"
    if len(headers) == 3 and "name" in headers[0].lower() and "position" in headers[1].lower():
        return "list_by_agency"
    if len(headers) == 4 and ("rank" in headers[0].lower()) and "mother unit" in joined:
        return "list_ranked_highest_to_lowest"
    if len(headers) == 3 and "rank" in headers[0].lower() and "name" in headers[1].lower():
        return "list_ranked_highest_to_lowest"
    if len(headers) == 3 and "name of officer" in headers[0].lower() and "mother unit" in headers[1].lower():
        return "list_alphabetical"
    if len(headers) == 2 and "acronym" in headers[1].lower():
        return "annex_agency_acronyms"
    if len(headers) == 2 and ("affiliation" in joined or "affilitation" in joined or "government agency" in joined):
        return "annex_private_sector_representatives"
    if len(headers) == 2 and "exclusion" in joined:
        return "annex_excluded_agencies"
    if "reason for exclusion" in joined:
        return "summary_excluded_agencies"
    if "particulars" in joined and "percentage" in joined:
        return "summary_emoluments_breakdown"

    # Generic slug from first 3 non-empty header words
    raw = "_".join(h for h in headers[:3] if h)
    slug = re.sub(r"[^a-z0-9]+", "_", raw.lower()).strip("_")[:48]
    return slug or fallback


def group_words_into_lines(words, y_tol=3.0):
    """Group pdfplumber word dicts into visual horizontal lines sorted top-to-bottom, left-to-right."""
    if not words:
        return []
    sorted_w = sorted(words, key=lambda w: (w["top"], w["x0"]))
    lines = []
    cur_line = [sorted_w[0]]
    cur_top = sorted_w[0]["top"]
    for w in sorted_w[1:]:
        if abs(w["top"] - cur_top) <= y_tol:
            cur_line.append(w)
        else:
            cur_line.sort(key=lambda x: x["x0"])
            lines.append(cur_line)
            cur_line = [w]
            cur_top = w["top"]
    cur_line.sort(key=lambda x: x["x0"])
    lines.append(cur_line)
    return lines


def is_footer_or_footnote_line(line_words, page_bbox):
    """Return True if a line is clearly a page number, print stamp, Annex label, or bottom footnote."""
    if not line_words:
        return True
    pbottom = page_bbox[3]
    top = line_words[0]["top"]
    text = " ".join(w["text"] for w in line_words).strip()
    if not text:
        return True
    # Crystal Reports / ROSAS-WEB print timestamp footer (e.g. "ROSAS-WEB-20250403  601  4/3/2025 1:56:53PM")
    if "ROSAS-WEB" in text or re.search(r"\b\d{1,2}/\d{1,2}/\d{4}\s+\d{1,2}:\d{2}:\d{2}\s*[AP]M\b", text):
        return True
    # Standalone Annex footer/header label (e.g. "Annex A", "Annex B", "Annex D")
    if re.match(r"^Annex\s+[A-Z](?:\s*-\s*\d+)?$", text, re.IGNORECASE):
        return True
    # Standalone page number near bottom
    if top > pbottom - 55 and PAGE_NUM_RE.match(text):
        return True
    # Footnote lines near bottom starting with * or ** or Note: or wrapped footnote continuation
    if top > pbottom - 95:
        low = text.lower()
        if (
            text.startswith("*")
            or low.startswith("note:")
            or low.startswith("notes:")
            or low.startswith("source:")
            or low.startswith("legend:")
            or low.startswith("bsp ")
            or low.startswith("exchange rate")
            or low.startswith("total amount includes")
            or low.startswith("amounts are")
            or low.startswith("gross of tax")
            or low.startswith("which can be found in part")
            or low.startswith("no submitted data")
        ):
            return True
    return False


def is_valid_header_box(table_obj, extracted_rows, page_num, page_height):
    """Filter out decorative cover frames, chart boxes, empty boxes, and narrative text boxes."""
    if not extracted_rows:
        return False
    ncols = len(extracted_rows[0])
    if ncols < 2:
        return False
    nrows = len(extracted_rows)
    # Cover / divider pages often have decorative borders/boxes on pages 1..6
    if page_num <= 6:
        joined = " ".join(norm_ws(c) for r in extracted_rows for c in r if c)
        if not joined or "COMMISSION ON AUDIT" in joined.upper() or "REPORT ON SALARIES" in joined.upper():
            return False
        if re.match(r"^CY\s*\d{2}\s*\d{2}$", joined, re.IGNORECASE):
            return False
        if len(joined) < 6:
            return False

    flat = flatten_header_rows(extracted_rows[:2] if nrows > 1 else extracted_rows)
    non_empty = [h for h in flat if h and not h.startswith("Col_")]
    if len(non_empty) < 2:
        return False
    # Reject narrative paragraphs wrapped inside a box
    if any(len(h) > 120 for h in non_empty):
        return False
    # Reject boxes where every non-empty header is identical or tiny garbage like "EE"
    if len(set(h.lower() for h in non_empty)) == 1 and len(non_empty[0]) <= 4:
        return False
    # On Part I intro/chart pages (pages 1..13), reject boxed section banners ("INTRODUCTION")
    # and bar-chart axes/legends whose detected "headers" are numeric values or chart categories.
    if page_num <= 13:
        joined_hdr = " ".join(non_empty).upper()
        if "INTRODUCTION" in joined_hdr and len(set(h.upper() for h in non_empty)) <= 2:
            return False
        if "WATER DISTRICTS" in joined_hdr and "PRIVATE SECTOR" in joined_hdr:
            return False
        numeric_hdrs = sum(
            1 for h in non_empty if re.match(r"^[\d,.\s\-]+$", h)
        )
        if numeric_hdrs >= max(2, len(non_empty) // 2):
            return False
    return True


def get_column_intervals_from_table(table_obj):
    """Extract sorted vertical column x-boundaries [x0, x1, ..., xk] from a pdfplumber Table."""
    # Prefer column objects directly from pdfplumber
    if table_obj.columns:
        xs = [round(col.bbox[0], 2) for col in table_obj.columns]
        xs.append(round(table_obj.columns[-1].bbox[2], 2))
        return xs
    xs = sorted(set([round(c[0], 2) for c in table_obj.cells] + [round(c[2], 2) for c in table_obj.cells]))
    return xs


def assign_line_to_columns(line_words, xs, headers, is_by_agency=False, numeric_from_col=None):
    """
    Map a line of words into column strings defined by vertical x-boundaries `xs`.
    Preserves spanning agency subheaders in By-Agency tables and protects text columns
    from slight overflow into adjacent numeric columns.
    """
    ncols = len(xs) - 1
    cells = [[] for _ in range(ncols)]

    # Special case 1: By-Agency 3-col table (`NAME | POSITION | AMOUNT`)
    # Agency headers (e.g. "Civil Aviation Authority of the Philippines") have no amount in col 2
    # and form a single continuous phrase starting in col 0 that may cross x1.
    if is_by_agency and ncols == 3:
        # Check if any word sits in the AMOUNT column (col 2)
        has_amount = any(
            ((w["x0"] + w["x1"]) / 2.0 >= xs[2] - 8.0) and MONEY_RE.match(w["text"])
            for w in line_words
        )
        if not has_amount and line_words[0]["x0"] < xs[1] - 10.0:
            # Check if there's a large column gap between words (which would indicate Name + Position without amount)
            gaps = [
                line_words[k + 1]["x0"] - line_words[k]["x1"]
                for k in range(len(line_words) - 1)
            ]
            max_gap = max(gaps) if gaps else 0.0
            if max_gap < 18.0:
                row = [""] * ncols
                row[0] = " ".join(w["text"] for w in line_words)
                return row

    # Special case 1b: 2-col Annex tables (`Agency | Acronym`, `Name | Affiliation`)
    # All-caps category headers (e.g. "GOVERNMENT-OWNED OR -CONTROLLED CORPORATIONS")
    # span across the split point without a column gap; keep them intact in col 0.
    if ncols == 2 and line_words[0]["x0"] < xs[1] - 10.0:
        full_line = " ".join(w["text"] for w in line_words)
        if full_line.isupper() and len(line_words) >= 2:
            gaps = [
                line_words[k + 1]["x0"] - line_words[k]["x1"]
                for k in range(len(line_words) - 1)
            ]
            if max(gaps) < 18.0:
                return [full_line, ""]

    for w in line_words:
        xc = (w["x0"] + w["x1"]) / 2.0
        txt = w["text"]

        # Find column index
        col_idx = None
        if numeric_from_col is not None:
            # For Details / Indirect Benefits Details tables:
            # Numeric money columns are right-aligned; text columns are on the left.
            is_money = bool(MONEY_RE.match(txt))
            if is_money and w["x1"] >= xs[numeric_from_col] - 4.0:
                # Assign right-aligned money token using its right-weighted center
                x_probe = w["x1"] - min(4.0, (w["x1"] - w["x0"]) * 0.35)
                for j in range(numeric_from_col, ncols):
                    if xs[j] - 4.0 <= x_probe <= xs[j + 1] + 6.0:
                        col_idx = j
                        break
                if col_idx is None:
                    # Nearest numeric column by right edge
                    col_idx = min(
                        range(numeric_from_col, ncols),
                        key=lambda j: abs(w["x1"] - xs[j + 1]),
                    )
            elif not is_money and w["x0"] < xs[numeric_from_col] + 20.0:
                # Non-numeric text spilling slightly into first numeric column stays in last text column
                for j in range(numeric_from_col):
                    if xc <= xs[j + 1] + 2.0:
                        col_idx = j
                        break
                if col_idx is None:
                    col_idx = numeric_from_col - 1

        if col_idx is None:
            # Standard interval assignment by x_center (with outer-edge clamping)
            if xc < xs[0]:
                col_idx = 0
            elif xc >= xs[-1]:
                col_idx = ncols - 1
            else:
                for j in range(ncols):
                    if xs[j] <= xc < xs[j + 1]:
                        col_idx = j
                        break
                if col_idx is None:
                    col_idx = ncols - 1

        cells[col_idx].append(txt)

    row = [" ".join(c).strip() for c in cells]
    # Special case: Rank digit glued to uppercase Name in dense Indirect Benefits Details (e.g. CY-2020 "1LAGDAMEO, ...")
    if (
        ncols >= 3
        and "rank" in headers[0].lower()
        and "name" in headers[1].lower()
        and not row[0]
        and row[1]
    ):
        m = re.match(r"^(\d+)([A-ZÑ][A-ZÑ,.\-\s]+.*)$", row[1])
        if m:
            row[0] = m.group(1)
            row[1] = m.group(2).strip()
    return row


def split_overflowing_words_at_boundary(page_crop, words, boundary_x):
    """
    Handle the rare case (e.g. CY-2021 p.988) where an ultra-long name in col 0
    physically touches/overlaps the first numeric amount in col 1 so extract_words()
    merges them into one token. If a word crosses `boundary_x` and contains both
    letters and a trailing/embedded numeric amount, split its chars by x0/text.
    """
    fixed = []
    for w in words:
        if w["x0"] < boundary_x - 3.0 and w["x1"] > boundary_x + 8.0:
            # Check if splitting at a money-like suffix works cleanly
            m = re.match(r"^(.*?)(\d{1,3}(?:,\d{3})*\.\d{2})$", w["text"])
            if m and m.group(1).strip():
                left_txt, right_txt = m.group(1).strip(), m.group(2)
                w1 = dict(w, text=left_txt, x1=min(boundary_x - 1.0, w["x1"]))
                w2 = dict(w, text=right_txt, x0=max(boundary_x + 1.0, w["x0"]))
                fixed.extend([w1, w2])
                continue
        fixed.append(w)
    return fixed


def extract_rows_below_header_box(page, table_obj, headers, next_top=None):
    """Extract all tabular rows below a drawn header box using its exact column x-boundaries."""
    xs = get_column_intervals_from_table(table_obj)
    ncols = len(xs) - 1
    if ncols < 2:
        return []

    bbox = table_obj.bbox
    px0, ptop, px1, pbottom = page.bbox
    y_start = max(ptop, bbox[3] + 0.5)
    y_end = min(pbottom, next_top - 1.0 if next_top is not None else pbottom - 2.0)
    if y_end <= y_start + 5.0:
        return []

    crop_bbox = (px0, y_start, px1, y_end)
    crop = page.within_bbox(crop_bbox)
    words = crop.extract_words(x_tolerance=1.5, y_tolerance=3, keep_blank_chars=False)
    if not words:
        return []

    # Determine table profile for smart column handling
    joined = " | ".join(h.lower() for h in headers)
    is_by_agency = (
        ncols == 3
        and "name" in headers[0].lower()
        and "position" in headers[1].lower()
    )
    numeric_from_col = None
    if ncols >= 8 and ("basic salary" in joined or "total" in joined):
        if "rank" in headers[0].lower() and "mother unit" in joined:
            numeric_from_col = 3  # Indirect Benefits Details (Rank, Name, Mother Unit, numbers...)
        else:
            numeric_from_col = 1  # Details of Salaries & Allowances (Name/Pos/Agency, numbers...)
            words = split_overflowing_words_at_boundary(crop, words, xs[1])
    elif ncols == 7 and "peso" in joined and "dollar" in joined:
        numeric_from_col = 3  # Indirect Benefits Summary (Rank, Name, Mother Unit, PESO, USD, ...)

    lines = group_words_into_lines(words, y_tol=3.2)
    rows = []
    for ln in lines:
        if is_footer_or_footnote_line(ln, page.bbox):
            continue
        # Skip repeated title / noise lines
        row = assign_line_to_columns(
            ln,
            xs,
            headers,
            is_by_agency=is_by_agency,
            numeric_from_col=numeric_from_col,
        )
        if any(row):
            rows.append(row)
    return rows


def find_whitespace_valley(lines, x_min, x_max, fallback_x, skip_spanning=False):
    """
    Find the widest empty/minimum-density vertical gap between x_min and x_max
    across all data lines. Ideal for borderless tables where headers are centered.
    """
    x_lo = max(0, int(x_min))
    x_hi = int(x_max)
    if x_hi <= x_lo + 4:
        return fallback_x

    counts = [0] * (x_hi - x_lo + 1)
    used_lines = 0
    for ln in lines:
        if skip_spanning and len(ln) >= 2:
            # Skip agency-subheader-like lines without numeric ending
            if not MONEY_RE.match(ln[-1]["text"]):
                continue
        used_lines += 1
        for w in ln:
            a = max(x_lo, int(w["x0"]))
            b = min(x_hi, int(w["x1"]))
            for x in range(a, b + 1):
                counts[x - x_lo] += 1

    if used_lines == 0:
        return fallback_x

    min_val = min(counts)
    # Find the widest contiguous run of values <= min_val + max(0, used_lines // 40)
    thresh = min_val + max(0, used_lines // 40)
    best_start, best_end = 0, 0
    cur_start = None
    for idx, c in enumerate(counts):
        if c <= thresh:
            if cur_start is None:
                cur_start = idx
        else:
            if cur_start is not None:
                if (idx - cur_start) > (best_end - best_start):
                    best_start, best_end = cur_start, idx
                cur_start = None
    if cur_start is not None and (len(counts) - cur_start) > (best_end - best_start):
        best_start, best_end = cur_start, len(counts)

    if best_end > best_start:
        return x_lo + (best_start + best_end) / 2.0
    return fallback_x


def extract_cy2002_details(page, lines):
    """
    Parse CY-2002 Part 2 ('Details of Salaries and Allowances ... For Calendar Year 2002')
    itemized per-officer layout into structured rows:
    [Item No., Name, Position/Agency, Particulars, Sub-Amount, Amount]
    """
    headers = ["Item No.", "Name", "Position/Agency", "Particulars", "Sub-Amount", "Amount"]
    # Find start of body (after 'Page N' or 'For Calendar Year 2002')
    start_idx = 0
    for idx, ln in enumerate(lines[:10]):
        txt = " ".join(w["text"] for w in ln)
        if re.match(r"^Page\s+\d+$", txt, re.IGNORECASE) or "Calendar Year 2002" in txt:
            start_idx = idx + 1

    rows = []
    cur_item = ""
    cur_name = ""
    cur_pos = ""
    for ln in lines[start_idx:]:
        if is_footer_or_footnote_line(ln, page.bbox):
            continue
        x0 = ln[0]["x0"]
        full_txt = " ".join(w["text"] for w in ln).strip()
        if not full_txt:
            continue

        # Check if line has a numeric amount on the right
        last_w = ln[-1]
        has_amt = bool(MONEY_RE.match(last_w["text"])) and last_w["x0"] > 380.0

        if not has_amt and x0 < 88.0:
            # Officer name line: e.g. "44. ALIP, JAIME ARISTOTLE"
            m = ITEM_START_RE.match(full_txt)
            if m:
                cur_item = m.group(1)
                cur_name = m.group(2).strip()
                cur_pos = ""
                continue
        if not has_amt and 85.0 <= x0 < 108.0:
            # Position/Agency line: e.g. "UNDERSECRETARY, DEPARTMENT OF SOCIAL WELFARE..."
            cur_pos = (cur_pos + " " + full_txt).strip() if cur_pos else full_txt
            continue

        if has_amt:
            label = " ".join(w["text"] for w in ln[:-1]).strip()
            amt = last_w["text"]
            # Sub-amount sits around x=410..465; main Amount/Totals sit around x=480..545
            if last_w["x1"] < 470.0:
                rows.append([cur_item, cur_name, cur_pos, label, amt, ""])
            else:
                rows.append([cur_item, cur_name, cur_pos, label, "", amt])
        elif x0 >= 108.0:
            # Wrapped position or label without amount
            if cur_pos and not rows:
                cur_pos = (cur_pos + " " + full_txt).strip()
            else:
                rows.append([cur_item, cur_name, cur_pos, full_txt, "", ""])

    return [(headers, rows, "cy2002_details")] if rows else []


def extract_borderless_tables(page):
    """
    Detect and extract borderless COA tables (CY-2002, CY-2009 Parts II-IV & Annexes,
    CY-2011 Ranked & Annexes, CY-2017..2024 Annexes).
    """
    words = page.extract_words(x_tolerance=1.8, y_tolerance=3, keep_blank_chars=False)
    if not words:
        return []
    lines = group_words_into_lines(words, y_tol=3.2)
    if len(lines) < 2:
        return []

    top_text = " ".join(" ".join(w["text"] for w in ln) for ln in lines[:10])
    top_upper = top_text.upper()

    # 1. CY-2002 Itemized Details
    if "DETAILS OF SALARIES AND ALLOWANCES" in top_upper and "CALENDAR YEAR 2002" in top_upper:
        return extract_cy2002_details(page, lines)

    # 2. Scan first 12 lines for a known column header line
    for idx, ln in enumerate(lines[:12]):
        txt = norm_ws(" ".join(w["text"] for w in ln))
        up = txt.upper()

        # 2a. CY-2002 Ranked: "Rank Name Allowances Received" (with "Total Salaries &" on line above)
        if "RANK" in up and "NAME" in up and "ALLOWANCES" in up:
            data_lines = [l for l in lines[idx + 1 :] if not is_footer_or_footnote_line(l, page.bbox)]
            if not data_lines:
                return []
            # Find x splits via whitespace valleys
            rank_x = find_whitespace_valley(data_lines, 115, 160, 135.0)
            amt_x = find_whitespace_valley(data_lines, 340, 445, 415.0)
            xs = [0.0, rank_x, amt_x, page.width]
            headers = ["Rank", "Name", "Total Salaries & Allowances Received"]
            rows = [assign_line_to_columns(l, xs, headers) for l in data_lines]
            rows = [r for r in rows if any(r)]
            return [(headers, rows, "borderless_cy2002_ranked")] if rows else []

        # 2b. Borderless By-Agency: "NAME POSITION AMOUNT" (e.g. CY-2009 Part II)
        if re.match(r"^NAME\s+POSITION\s+AMOUNT\*?(?:\s*\(?GROSS OF TAX\)?)?$", up):
            data_lines = [l for l in lines[idx + 1 :] if not is_footer_or_footnote_line(l, page.bbox)]
            if not data_lines:
                return []
            # Header word x0 positions give rough regions
            pos_hdr_x = next((w["x0"] for w in ln if w["text"].upper() == "POSITION"), page.width * 0.45)
            amt_hdr_x = next((w["x0"] for w in ln if "AMOUNT" in w["text"].upper()), page.width * 0.72)
            col1_x = find_whitespace_valley(data_lines, pos_hdr_x - 80, pos_hdr_x + 25, pos_hdr_x - 15, skip_spanning=True)
            col2_x = find_whitespace_valley(data_lines, amt_hdr_x - 60, amt_hdr_x + 15, amt_hdr_x - 10, skip_spanning=True)
            xs = [0.0, col1_x, col2_x, page.width]
            headers = ["NAME", "POSITION", "AMOUNT"]
            rows = [assign_line_to_columns(l, xs, headers, is_by_agency=True) for l in data_lines]
            rows = [r for r in rows if any(r)]
            return [(headers, rows, "borderless_by_agency")] if rows else []

        # 2c. Borderless Ranked or Alphabetical: "Name of Officer Mother Unit Amount"
        # (CY-2009 Parts III & IV, CY-2011 Ranked where "Ranked" / "No." wraps above/below)
        if "NAME OF OFFICER" in up and "MOTHER UNIT" in up and "AMOUNT" in up:
            # Skip an immediately following wrapped "No." line (CY-2011 Ranked)
            data_start = idx + 1
            if data_start < len(lines) and norm_ws(" ".join(w["text"] for w in lines[data_start])).upper() in ("NO.", "(GROSS OF TAX)", "GROSS OF TAX"):
                data_start += 1
            data_lines = [l for l in lines[data_start:] if not is_footer_or_footnote_line(l, page.bbox)]
            if not data_lines:
                return []

            # Detect whether data rows start with a numeric rank column
            leading_ints = sum(1 for l in data_lines[:15] if PURE_INT_RE.match(l[0]["text"]))
            has_rank = leading_ints >= max(2, min(5, len(data_lines) // 2))

            name_hdr_x = next((w["x0"] for w in ln if w["text"].upper() == "NAME"), 140.0)
            unit_hdr_x = next((w["x0"] for w in ln if w["text"].upper() == "MOTHER"), 300.0)
            amt_hdr_x = next((w["x0"] for w in ln if "AMOUNT" in w["text"].upper()), 440.0)

            col_unit_x = find_whitespace_valley(data_lines, unit_hdr_x - 60, unit_hdr_x + 20, unit_hdr_x - 12)
            col_amt_x = find_whitespace_valley(data_lines, amt_hdr_x - 45, amt_hdr_x + 20, amt_hdr_x - 5)

            if has_rank:
                # Find gap between rank digits and officer name
                rank_right_max = max(l[0]["x1"] for l in data_lines[:20] if PURE_INT_RE.match(l[0]["text"]))
                col_name_x = find_whitespace_valley(data_lines, rank_right_max - 2, max(rank_right_max + 25, name_hdr_x), rank_right_max + 4)
                xs = [0.0, col_name_x, col_unit_x, col_amt_x, page.width]
                headers = ["Rank No.", "Name of Officer", "Mother Unit", "Amount"]
            else:
                xs = [0.0, col_unit_x, col_amt_x, page.width]
                headers = ["Name of Officer", "Mother Unit", "Amount"]

            rows = [assign_line_to_columns(l, xs, headers) for l in data_lines]
            rows = [r for r in rows if any(r)]
            return [(headers, rows, "borderless_officer_list")] if rows else []

        # 2d. Borderless 2-col Annex: "NAME OF OFFICER/DESIGNATION AFFILIATION" (or typo AFFILITATION)
        if "NAME OF OFFICER" in up and ("AFFILIATION" in up or "AFFILITATION" in up or "GOVERNMENT AGENCY" in up):
            data_lines = [l for l in lines[idx + 1 :] if not is_footer_or_footnote_line(l, page.bbox)]
            if not data_lines:
                return []
            right_hdr_x = next(
                (w["x0"] for w in ln if any(k in w["text"].upper() for k in ("AFFIL", "GOVERNMENT"))),
                page.width * 0.58,
            )
            split_x = find_whitespace_valley(data_lines, right_hdr_x - 50, right_hdr_x + 15, right_hdr_x - 10)
            xs = [0.0, split_x, page.width]
            right_hdr = "Affiliation" if "AFFIL" in up else "Government Agency/ies"
            headers = ["Name of Officer/Designation", right_hdr]
            rows = [assign_line_to_columns(l, xs, headers) for l in data_lines]
            rows = [r for r in rows if any(r)]
            return [(headers, rows, "borderless_annex_private")] if rows else []

        # 2e. Borderless 2-col Annex: "AGENCY ACRONYM"
        if re.match(r"^AGENCY\s+ACRONYM$", up):
            data_lines = [l for l in lines[idx + 1 :] if not is_footer_or_footnote_line(l, page.bbox)]
            if not data_lines:
                return []
            acr_hdr_x = next((w["x0"] for w in ln if w["text"].upper() == "ACRONYM"), page.width * 0.68)
            split_x = find_whitespace_valley(data_lines, acr_hdr_x - 70, acr_hdr_x + 15, acr_hdr_x - 15)
            xs = [0.0, split_x, page.width]
            headers = ["Agency", "Acronym"]
            rows = [assign_line_to_columns(l, xs, headers) for l in data_lines]
            rows = [r for r in rows if any(r)]
            return [(headers, rows, "borderless_annex_acronyms")] if rows else []

        # 2f. Borderless 2-col Annex: "AGENCY REASON FOR EXCLUSION"
        if "AGENCY" in up and "REASON FOR EXCLUSION" in up:
            data_lines = [l for l in lines[idx + 1 :] if not is_footer_or_footnote_line(l, page.bbox)]
            if not data_lines:
                return []
            rea_hdr_x = next((w["x0"] for w in ln if w["text"].upper() == "REASON"), page.width * 0.55)
            split_x = find_whitespace_valley(data_lines, rea_hdr_x - 50, rea_hdr_x + 15, rea_hdr_x - 10)
            xs = [0.0, split_x, page.width]
            headers = ["Agency", "Reason for Exclusion"]
            rows = [assign_line_to_columns(l, xs, headers) for l in data_lines]
            rows = [r for r in rows if any(r)]
            return [(headers, rows, "borderless_annex_excluded")] if rows else []

    # 3. Continuation pages of numbered 2-col Agency|Acronym Annex (e.g. CY-2018 p.1168+, CY-2019 p.1209+)
    # where the "Agency Acronym" header is not repeated on continuation pages.
    data_lines = [l for l in lines if not is_footer_or_footnote_line(l, page.bbox)]
    numbered = [
        l for l in data_lines[:20]
        if len(l) >= 3 and re.match(r"^\d+\.$", l[0]["text"]) and not MONEY_RE.match(l[-1]["text"])
    ]
    if len(numbered) >= 5:
        # Check for a consistent wide horizontal gap into a right-hand acronym column
        gap_starts = []
        for l in numbered:
            gaps = [
                (l[k + 1]["x0"] - l[k]["x1"], l[k]["x1"], l[k + 1]["x0"])
                for k in range(len(l) - 1)
                if l[k + 1]["x0"] > page.width * 0.52
            ]
            if gaps:
                best = max(gaps, key=lambda g: g[0])
                if best[0] >= 12.0:
                    gap_starts.append(best[2])
        if len(gap_starts) >= max(4, len(numbered) // 2):
            med_right = sorted(gap_starts)[len(gap_starts) // 2]
            split_x = find_whitespace_valley(data_lines, med_right - 45, med_right + 5, med_right - 8)
            xs = [0.0, split_x, page.width]
            headers = ["Agency", "Acronym"]
            rows = [assign_line_to_columns(l, xs, headers) for l in data_lines]
            rows = [r for r in rows if any(r)]
            return [(headers, rows, "borderless_annex_acronyms")] if rows else []

    return []


def clean_full_grid_table(headers, rows):
    """
    Collapse artifact sub-columns produced by pdfplumber on Word-exported full-grid tables
    (e.g. merged cells split into 4 duplicate 'Particulars' columns or a trailing 1-char 't' col).
    """
    if not headers or not rows:
        return headers, rows

    ncols = len(headers)
    # Group contiguous columns whose normalized base header matches, OR where a trailing col is 1-2 chars
    groups = []
    for j in range(ncols):
        h = headers[j]
        base = h.split(" - ")[0].strip().lower()
        all_empty_data = all(not (r[j] if j < len(r) else "") for r in rows)
        if groups:
            prev_idxs = groups[-1]
            prev_h = headers[prev_idxs[0]]
            prev_base = prev_h.split(" - ")[0].strip().lower()
            # Merge into previous group if same base header, or tiny 1-2 char header fragment with empty data
            if (base and base == prev_base) or (len(h) <= 2 and all_empty_data):
                prev_idxs.append(j)
                continue
        groups.append([j])

    new_headers = []
    new_rows = [[] for _ in range(len(rows))]
    for grp in groups:
        # Combine header parts cleanly
        h_parts = []
        for j in grp:
            hj = headers[j]
            if not hj:
                continue
            if h_parts and len(hj) <= 2 and not hj.isdigit():
                # Re-attach split trailing letter like "amoun" + "t" -> "amount"
                h_parts[-1] = h_parts[-1] + hj
            elif hj not in h_parts and (not h_parts or hj.lower() not in h_parts[0].lower()):
                h_parts.append(hj)
        col_h = " ".join(h_parts).strip()
        col_vals = []
        for ri, r in enumerate(rows):
            vals = [r[j] for j in grp if j < len(r) and r[j]]
            col_vals.append(" ".join(vals).strip())
        # Skip completely empty columns
        if not col_h and not any(col_vals):
            continue
        new_headers.append(col_h or f"Col_{len(new_headers)+1}")
        for ri, v in enumerate(col_vals):
            new_rows[ri].append(v)

    return new_headers, [r for r in new_rows if any(r)]


def extract_page_tables(page, page_num):
    """
    Extract all tables on a single page.
    Returns list of (headers, rows, method) tuples.
    """
    # Guard against decorative pages with hundreds/thousands of curves stalling find_tables()
    if len(page.curves) > 200:
        p_for_tables = page.filter(lambda obj: obj.get("object_type") != "curve")
    else:
        p_for_tables = page

    tables = p_for_tables.find_tables()
    # Sort tables top-to-bottom
    tables.sort(key=lambda t: t.bbox[1])

    results = []
    valid_tables = []
    for t in tables:
        ex = t.extract()
        if is_valid_header_box(t, ex, page_num, page.height):
            valid_tables.append((t, ex))

    if valid_tables:
        for idx, (t, ex) in enumerate(valid_tables):
            nrows = len(ex)
            next_top = valid_tables[idx + 1][0].bbox[1] if idx + 1 < len(valid_tables) else None

            row0_txt = " ".join(norm_ws(c) for c in ex[0] if c).lower()
            is_small_full_grid = (
                nrows >= 3
                and ("reason for exclusion" in row0_txt or "particulars" in row0_txt)
            )
            if nrows <= 2 or (nrows == 3 and not is_small_full_grid):
                # Header-box table: headers inside box, data rows projected below box
                headers = flatten_header_rows(ex)
                rows = extract_rows_below_header_box(page, t, headers, next_top=next_top)
                if rows:
                    results.append((headers, rows, "header_box"))
            else:
                # Full-grid table (e.g. Part I summary / exclusion counts)
                # Detect if row 0+1 are header or just row 0
                hdr_rows = ex[:1]
                data_start = 1
                if nrows >= 3 and any(c is None for c in ex[0]):
                    hdr_rows = ex[:2]
                    data_start = 2
                headers = flatten_header_rows(hdr_rows)
                rows = []
                for r in ex[data_start:]:
                    clean_r = [dedupe_faux_bold(norm_ws(c)) for c in r]
                    if any(clean_r):
                        rows.append(clean_r)
                headers, rows = clean_full_grid_table(headers, rows)
                if rows and len(headers) >= 2:
                    results.append((headers, rows, "full_grid"))

    # If no valid drawn-box tables yielded rows, try borderless table extraction
    if not results:
        results = extract_borderless_tables(page)

    return results


def process_page_chunk(args):
    """Worker function: extract tables for a contiguous chunk of 0-based page indices."""
    pdf_path, start_idx, end_idx = args
    chunk_results = []
    with pdfplumber.open(pdf_path) as pdf:
        for idx in range(start_idx, end_idx):
            page = pdf.pages[idx]
            page_num = idx + 1
            try:
                tables = extract_page_tables(page, page_num)
                if tables:
                    chunk_results.append((page_num, tables))
            except Exception as e:
                chunk_results.append((page_num, [("__ERROR__", [[str(e)]], "error")]))
    return chunk_results


def extract_pdf(pdf_path, output_root, workers=12, chunk_size=60):
    t0 = time.time()
    stem = os.path.splitext(os.path.basename(pdf_path))[0]
    year_dir = os.path.join(output_root, stem)
    os.makedirs(year_dir, exist_ok=True)

    # Clear previously generated CSVs in this year's folder to keep runs idempotent
    for old in glob.glob(os.path.join(year_dir, "*.csv")):
        os.remove(old)

    with pdfplumber.open(pdf_path) as pdf:
        total_pages = len(pdf.pages)

    chunks = [
        (pdf_path, s, min(s + chunk_size, total_pages))
        for s in range(0, total_pages, chunk_size)
    ]

    page_results = []
    if workers > 1 and len(chunks) > 1:
        with ProcessPoolExecutor(max_workers=min(workers, len(chunks))) as ex:
            for res in ex.map(process_page_chunk, chunks):
                page_results.extend(res)
    else:
        for ch in chunks:
            page_results.extend(process_page_chunk(ch))

    page_results.sort(key=lambda x: x[0])

    # Group contiguous/near-contiguous pages sharing the same normalized schema into logical tables.
    # Allow bridging up to 5 non-matching divider pages (e.g. GOCCs -> NGA section title page)
    # when the exact same schema resumes!
    logical_tables = []  # list of dicts: {schema_key, headers, pages, rows, methods}
    active_by_schema = {}  # schema_key -> index in logical_tables (most recent)
    errors = []

    for page_num, tbls in page_results:
        for headers, rows, method in tbls:
            if headers == "__ERROR__":
                errors.append({"page": page_num, "error": rows[0][0]})
                continue
            skey = normalize_schema_key(headers)
            # Check if we can append to the most recent table with this exact schema
            # (within 6 pages — bridges divider pages without merging unrelated tables far apart)
            if skey in active_by_schema:
                lt = logical_tables[active_by_schema[skey]]
                if page_num - lt["last_page"] <= 6:
                    lt["pages"].append(page_num)
                    lt["last_page"] = page_num
                    lt["methods"].add(method)
                    for r in rows:
                        lt["rows"].append([page_num] + r)
                    continue

            lt = {
                "schema_key": skey,
                "headers": headers,
                "first_page": page_num,
                "last_page": page_num,
                "pages": [page_num],
                "methods": {method},
                "rows": [[page_num] + r for r in rows],
            }
            active_by_schema[skey] = len(logical_tables)
            logical_tables.append(lt)

    # Write each logical table as its own CSV preserving its exact column structure
    manifest_tables = []
    used_names = defaultdict(int)
    total_rows = 0

    for idx, lt in enumerate(logical_tables, start=1):
        base_slug = slugify_table_name(lt["headers"])
        used_names[base_slug] += 1
        suffix = f"_{used_names[base_slug]}" if used_names[base_slug] > 1 else ""
        p_start = lt["first_page"]
        p_end = lt["last_page"]
        prange = f"p{p_start:04d}" if p_start == p_end else f"p{p_start:04d}-{p_end:04d}"
        csv_name = f"{idx:02d}_{base_slug}{suffix}_{prange}.csv"
        csv_path = os.path.join(year_dir, csv_name)

        out_headers = ["source_page"] + list(lt["headers"])
        ncols = len(out_headers)

        with open(csv_path, "w", newline="", encoding="utf-8-sig") as f:
            writer = csv.writer(f)
            writer.writerow(out_headers)
            for r in lt["rows"]:
                # Pad/trim defensively to exact header column count
                if len(r) < ncols:
                    r = r + [""] * (ncols - len(r))
                elif len(r) > ncols:
                    r = r[: ncols - 1] + [" ".join(str(x) for x in r[ncols - 1 :])]
                writer.writerow(r)

        row_cnt = len(lt["rows"])
        total_rows += row_cnt
        manifest_tables.append(
            {
                "file": csv_name,
                "first_page": p_start,
                "last_page": p_end,
                "page_count": len(set(lt["pages"])),
                "row_count": row_cnt,
                "column_count": len(lt["headers"]),
                "columns": list(lt["headers"]),
                "methods": sorted(lt["methods"]),
            }
        )

    elapsed = round(time.time() - t0, 2)
    manifest = {
        "source_pdf": os.path.basename(pdf_path),
        "total_pages": total_pages,
        "pages_with_tables": len(page_results),
        "tables_extracted": len(manifest_tables),
        "total_rows": total_rows,
        "elapsed_seconds": elapsed,
        "errors": errors,
        "tables": manifest_tables,
    }
    with open(os.path.join(year_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)

    print(
        f"[{stem}] {total_pages:4d} pages | {len(page_results):4d} table-pages | "
        f"{len(manifest_tables):2d} CSVs | {total_rows:7d} rows | {elapsed:5.1f}s"
        + (f" | ERRORS={len(errors)}" if errors else ""),
        flush=True,
    )
    return manifest


def main():
    parser = argparse.ArgumentParser(description="Extract tabular data from COA ROSA PDFs into per-year CSVs.")
    parser.add_argument("--inputs-dir", default="./inputs", help="Directory containing CY-*.pdf files")
    parser.add_argument("--output-dir", default="./output_csv", help="Root directory for per-year CSV folders")
    parser.add_argument("--years", nargs="*", help="Optional filter, e.g. --years CY-2002 CY-2024")
    parser.add_argument("--workers", type=int, default=12, help="Number of parallel worker processes")
    args = parser.parse_args()

    pdfs = sorted(glob.glob(os.path.join(args.inputs_dir, "*.pdf")))
    if args.years:
        wanted = {y.replace(".pdf", "").upper() for y in args.years}
        pdfs = [p for p in pdfs if os.path.splitext(os.path.basename(p))[0].upper() in wanted]

    if not pdfs:
        print(f"No matching PDFs found in {args.inputs_dir}")
        return

    os.makedirs(args.output_dir, exist_ok=True)
    print(f"Extracting {len(pdfs)} PDF(s) using {args.workers} workers -> {args.output_dir}", flush=True)

    all_manifests = []
    t_all = time.time()
    for pdf_path in pdfs:
        m = extract_pdf(pdf_path, args.output_dir, workers=args.workers)
        all_manifests.append(m)

    # Rebuild summary.json from all year manifests present in output_dir
    all_year_manifests = []
    for mpath in sorted(glob.glob(os.path.join(args.output_dir, "CY-*", "manifest.json"))):
        with open(mpath, encoding="utf-8") as mf:
            all_year_manifests.append(json.load(mf))

    summary = {
        "total_pdfs": len(all_year_manifests),
        "total_rows": sum(m["total_rows"] for m in all_year_manifests),
        "total_csv_files": sum(m["tables_extracted"] for m in all_year_manifests),
        "last_run_elapsed_seconds": round(time.time() - t_all, 2),
        "years": [
            {
                "source_pdf": m["source_pdf"],
                "total_pages": m["total_pages"],
                "pages_with_tables": m["pages_with_tables"],
                "tables_extracted": m["tables_extracted"],
                "total_rows": m["total_rows"],
                "errors": len(m["errors"]),
            }
            for m in all_year_manifests
        ],
    }
    summary_path = os.path.join(args.output_dir, "summary.json")
    with open(summary_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)

    print(
        f"\nDONE! Extracted {summary['total_csv_files']} CSV files ({summary['total_rows']:,} total rows) "
        f"across {summary['total_pdfs']} PDFs in {summary['last_run_elapsed_seconds']:.1f}s.",
        flush=True,
    )


if __name__ == "__main__":
    main()
