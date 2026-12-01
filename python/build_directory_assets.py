#!/usr/bin/env python3
"""
Build SEO-ready directory assets for BetterGov.ph COA ROSA Explorer:
  1. Adds deterministic, collision-free `slug` fields to `public/data/departments.json`
  2. Generates `public/data/people.json` containing ALL unique government officials
     across all 17 annual reports (2002, 2009-2024) with full yearly history
  3. Generates `public/data/seo_agencies.json` (compact lookup for Cloudflare Worker SEO meta tags)
  4. Generates `public/robots.txt` and `public/sitemap.xml` for search engine indexing
"""

import glob
import json
import os
import re
from datetime import datetime, timezone
from xml.sax.saxutils import escape as xml_escape

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUBLIC_DIR = os.path.join(ROOT_DIR, "public")
DATA_DIR = os.path.join(PUBLIC_DIR, "data")
SITE_ORIGIN = "https://salaries.bettergov.ph"


def slugify(text: str, fallback: str = "item") -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower().strip()).strip("-")
    return s[:96].rstrip("-") or fallback


def main() -> None:
    # 1. Assign deterministic unique slugs to departments.json
    dept_path = os.path.join(DATA_DIR, "departments.json")
    with open(dept_path, "r", encoding="utf-8") as f:
        depts = json.load(f)

    # Sort descending by totalAll so the primary record always gets the cleanest canonical slug
    depts.sort(key=lambda d: (-(d.get("totalAll") or 0), d.get("agency") or ""))

    used_dept_slugs: set[str] = set()
    seo_agencies: dict[str, list] = {}
    for d in depts:
        base = slugify(d.get("agency", ""), "agency")
        slug = base
        if slug in used_dept_slugs:
            sec_slug = slugify(d.get("sector", ""), "other")
            candidate = f"{base}-{sec_slug}"
            if candidate not in used_dept_slugs:
                slug = candidate
            else:
                n = 2
                while f"{base}-{n}" in used_dept_slugs:
                    n += 1
                slug = f"{base}-{n}"
        used_dept_slugs.add(slug)
        d["slug"] = slug
        seo_agencies[slug] = [
            d.get("agency", ""),
            d.get("sector", ""),
            d.get("region", ""),
            round(float(d.get("totalAll") or 0), 2),
            round(float(d["payoutLatest"]), 2) if d.get("payoutLatest") is not None else None,
            int(d["officialsLatest"]) if d.get("officialsLatest") is not None else None,
            int(d.get("firstYear") or 2009),
            int(d.get("lastYear") or 2025),
            int(d.get("totalRecords") or 0),
        ]

    with open(dept_path, "w", encoding="utf-8") as f:
        json.dump(depts, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Updated departments.json with {len(depts)} unique slugs.")

    seo_ag_path = os.path.join(DATA_DIR, "seo_agencies.json")
    with open(seo_ag_path, "w", encoding="utf-8") as f:
        json.dump(seo_agencies, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote seo_agencies.json ({os.path.getsize(seo_ag_path) / 1024:.1f} KB).")

    # 2. Build full people directory index from public/data/years/*.json (2009-2024; 2002 hidden)
    year_files = sorted(glob.glob(os.path.join(DATA_DIR, "years", "*.json")))
    people: dict[str, dict] = {}
    years_seen: list[int] = []

    for yf in year_files:
        with open(yf, "r", encoding="utf-8") as f:
            yd = json.load(f)
        yr = int(yd["year"])
        if yr < 2009:
            continue
        years_seen.append(yr)
        for r in yd["officials"]:
            name = (r[1] or "").strip()
            key = name.upper()
            if not key:
                continue
            rank = int(r[0]) if r[0] is not None else None
            unit = (r[2] or "").strip()
            agency = (r[3] or "").strip()
            sector = (r[4] or "").strip()
            position = (r[5] or "").strip()
            tier = (r[6] or "Other").strip() or "Other"
            pos_cnt = int(r[7] or 1)
            amt = round(float(r[8] or 0), 2)

            p = people.get(key)
            if p is None:
                p = {
                    "name": name,
                    "firstYear": yr,
                    "lastYear": yr,
                    "total": 0.0,
                    "peakAmount": -1.0,
                    "peakYear": yr,
                    "latestAmount": amt,
                    "sector": sector or "Unknown",
                    "agency": agency or unit,
                    "unit": unit,
                    "position": position,
                    "tier": tier,
                    "agencies": set(),
                    "units": set(),
                    "history": [],
                }
                people[key] = p

            if yr < p["firstYear"]:
                p["firstYear"] = yr
            if yr >= p["lastYear"]:
                p["lastYear"] = yr
                p["name"] = name
                p["latestAmount"] = amt
                if sector:
                    p["sector"] = sector
                if agency or unit:
                    p["agency"] = agency or unit
                if unit:
                    p["unit"] = unit
                if position:
                    p["position"] = position
                if tier:
                    p["tier"] = tier

            p["total"] = round(p["total"] + amt, 2)
            if amt > p["peakAmount"]:
                p["peakAmount"] = amt
                p["peakYear"] = yr
            if agency:
                p["agencies"].add(agency)
            elif unit:
                p["agencies"].add(unit)
            if unit:
                p["units"].add(unit)

            p["history"].append([yr, amt, rank, pos_cnt])

    # Intern strings for compact payload
    sectors: list[str] = []
    sector_idx: dict[str, int] = {}
    tiers: list[str] = []
    tier_idx: dict[str, int] = {}
    agencies: list[str] = []
    agency_idx: dict[str, int] = {}

    def intern(arr: list[str], idx: dict[str, int], val: str) -> int:
        if val not in idx:
            idx[val] = len(arr)
            arr.append(val)
        return idx[val]

    sorted_people = sorted(people.values(), key=lambda x: (-x["total"], x["name"]))
    slug_counts: dict[str, int] = {}
    rows: list[list] = []

    for p in sorted_people:
        base = slugify(p["name"], "official")
        cnt = slug_counts.get(base, 0) + 1
        slug_counts[base] = cnt
        slug = base if cnt == 1 else f"{base}-{cnt}"
        ag_ids = [intern(agencies, agency_idx, a) for a in sorted(p["agencies"])]
        unit_ids = [intern(agencies, agency_idx, u) for u in sorted(p["units"])]
        p["history"].sort(key=lambda h: h[0])
        rows.append(
            [
                slug,
                p["name"],
                p["firstYear"],
                p["lastYear"],
                len(p["history"]),
                p["total"],
                p["peakAmount"],
                p["peakYear"],
                p["latestAmount"],
                intern(sectors, sector_idx, p["sector"]),
                intern(agencies, agency_idx, p["agency"]),
                intern(tiers, tier_idx, p["tier"]),
                p["position"],
                ag_ids,
                p["history"],
                unit_ids,
            ]
        )

    people_payload = {
        "totalCount": len(rows),
        "sectors": sectors,
        "tiers": tiers,
        "agencies": agencies,
        "rows": rows,
    }
    people_path = os.path.join(DATA_DIR, "people.json")
    with open(people_path, "w", encoding="utf-8") as f:
        json.dump(people_payload, f, ensure_ascii=False, separators=(",", ":"))
    print(
        f"Wrote people.json ({len(rows)} unique officials, "
        f"{os.path.getsize(people_path) / (1024 * 1024):.2f} MB)."
    )

    # 3. Generate robots.txt and sitemap.xml
    robots_path = os.path.join(PUBLIC_DIR, "robots.txt")
    with open(robots_path, "w", encoding="utf-8") as f:
        f.write(
            "User-agent: *\n"
            "Allow: /\n\n"
            f"Sitemap: {SITE_ORIGIN}/sitemap.xml\n"
        )
    print("Wrote public/robots.txt.")

    lastmod = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    urls: list[tuple[str, str, str]] = [
        (f"{SITE_ORIGIN}/", "1.0", "monthly"),
        (f"{SITE_ORIGIN}/agencies", "0.9", "monthly"),
        (f"{SITE_ORIGIN}/people", "0.9", "monthly"),
        (f"{SITE_ORIGIN}/sectors", "0.8", "monthly"),
        (f"{SITE_ORIGIN}/pay-mix", "0.8", "monthly"),
        (f"{SITE_ORIGIN}/regions", "0.8", "monthly"),
        (f"{SITE_ORIGIN}/sources", "0.8", "monthly"),
        (f"{SITE_ORIGIN}/methodology", "0.8", "monthly"),
    ]
    for yr in sorted(years_seen, reverse=True):
        urls.append((f"{SITE_ORIGIN}/year/{yr}", "0.8", "yearly"))
    for d in depts:
        urls.append((f"{SITE_ORIGIN}/agencies/{d['slug']}", "0.7", "yearly"))

    sitemap_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc, prio, freq in urls:
        sitemap_lines.append(
            f"  <url><loc>{xml_escape(loc)}</loc><lastmod>{lastmod}</lastmod>"
            f"<changefreq>{freq}</changefreq><priority>{prio}</priority></url>"
        )
    sitemap_lines.append("</urlset>\n")

    sitemap_path = os.path.join(PUBLIC_DIR, "sitemap.xml")
    with open(sitemap_path, "w", encoding="utf-8") as f:
        f.write("\n".join(sitemap_lines))
    print(f"Wrote public/sitemap.xml ({len(urls)} URLs).")


if __name__ == "__main__":
    main()
