#!/usr/bin/env python3
"""
Export compact, pre-aggregated JSON bundles from `python/parquet/*.parquet`
into `../public/data/` for the Vite React web explorer.

Generates:
  - public/data/overview.json            (macro KPIs, yearly trends, sectors, tiers, regions, top lists)
  - public/data/departments.json         (all 1,549 agencies with multi-year trend history + 2024 metrics)
  - public/data/years/<year>.json        (full official & agency-roster dataset for each year 2002, 2009-2024)
"""

import json
import math
import os
import time

import duckdb
import pandas as pd


def clean_val(v):
    if v is None:
        return None
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if hasattr(v, "item"):
        v = v.item()
        if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
            return None
    return v


def df_to_records(df):
    cols = list(df.columns)
    return [
        {c: clean_val(val) for c, val in zip(cols, row)}
        for row in df.itertuples(index=False, name=None)
    ]


def write_json(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    kb = os.path.getsize(path) / 1024.0
    print(f"  Wrote {os.path.relpath(path):42s} | {kb:7.1f} KB", flush=True)


def main():
    t0 = time.time()
    p = os.path.abspath("./parquet")
    out = os.path.abspath("../public/data")
    os.makedirs(os.path.join(out, "years"), exist_ok=True)

    con = duckdb.connect()
    print(f"Exporting web JSON bundles from {p} -> {out}\n", flush=True)

    # 1. Overview JSON
    by_year = df_to_records(con.execute(f"""
        WITH ranked AS (
            SELECT
                year,
                COUNT(*) AS officials,
                ROUND(SUM(amount), 2) AS total,
                ROUND(AVG(amount), 2) AS mean,
                ROUND(MEDIAN(amount), 2) AS median,
                ROUND(QUANTILE_CONT(amount, 0.90), 2) AS p90,
                ROUND(MAX(amount), 2) AS max,
                ARG_MAX(name, amount) AS topEarner,
                ARG_MAX(mother_unit, amount) AS topEarnerUnit,
                SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) AS zeroPay
            FROM '{p}/officials_ranked.parquet'
            GROUP BY year
        ),
        ag AS (
            SELECT year, COUNT(DISTINCT agency) AS agencies, COUNT(*) AS roleRecords
            FROM '{p}/salaries_by_agency.parquet'
            GROUP BY year
        ),
        comp AS (
            SELECT
                year,
                ROUND(SUM(COALESCE(basic_salary, 0)), 2) AS basic,
                ROUND(SUM(COALESCE(pera_adcom_honorarium, 0)), 2) AS pera,
                ROUND(SUM(COALESCE(allowances, 0)), 2) AS allowances,
                ROUND(SUM(COALESCE(bonus_incentives_benefits, 0)), 2) AS bonuses,
                ROUND(SUM(COALESCE(others, 0)), 2) AS others,
                ROUND(SUM(COALESCE(prior_years_adjustment, 0)), 2) AS priorAdj,
                ROUND(SUM(COALESCE(discretionary_eme, 0)), 2) AS eme,
                ROUND(SUM(COALESCE(confidential_intelligence_fund, 0)), 2) AS cif
            FROM '{p}/details_person_summary.parquet'
            GROUP BY year
        ),
        ib AS (
            SELECT year, COUNT(*) AS ibRecipients, ROUND(SUM(total_amount), 2) AS ibTotal
            FROM '{p}/indirect_benefits_summary.parquet'
            GROUP BY year
        )
        SELECT
            r.year, r.officials, ag.agencies, ag.roleRecords,
            r.total, r.mean, r.median, r.p90, r.max, r.topEarner, r.topEarnerUnit, r.zeroPay,
            comp.basic, comp.pera, comp.allowances, comp.bonuses, comp.others, comp.priorAdj, comp.eme, comp.cif,
            ib.ibRecipients, ib.ibTotal
        FROM ranked r
        LEFT JOIN ag USING (year)
        LEFT JOIN comp USING (year)
        LEFT JOIN ib USING (year)
        ORDER BY r.year
    """).fetchdf())

    by_sector = df_to_records(con.execute(f"""
        SELECT
            sector_group AS sector,
            COUNT(DISTINCT agency) AS agencies,
            COUNT(*) AS records,
            COUNT(DISTINCT name_normalized) AS uniqueOfficials,
            ROUND(SUM(amount), 2) AS total,
            ROUND(AVG(amount), 2) AS mean,
            ROUND(MEDIAN(amount), 2) AS median,
            ROUND(QUANTILE_CONT(amount, 0.90), 2) AS p90,
            ROUND(MAX(amount), 2) AS max,
            SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) AS zeroPay
        FROM '{p}/salaries_by_agency.parquet'
        GROUP BY sector_group
        ORDER BY total DESC
    """).fetchdf())

    by_sector_yearly = df_to_records(con.execute(f"""
        SELECT
            year,
            sector_group AS sector,
            COUNT(DISTINCT agency) AS agencies,
            COUNT(*) AS records,
            ROUND(SUM(amount), 2) AS total,
            ROUND(AVG(amount), 2) AS mean,
            ROUND(MEDIAN(amount), 2) AS median
        FROM '{p}/salaries_by_agency.parquet'
        GROUP BY year, sector_group
        ORDER BY year, total DESC
    """).fetchdf())

    by_tier_yearly = df_to_records(con.execute(f"""
        SELECT
            year,
            position_tier AS tier,
            COUNT(*) AS roles,
            SUM(CASE WHEN amount > 0 THEN 1 ELSE 0 END) AS paidRoles,
            ROUND(SUM(amount), 2) AS total,
            ROUND(AVG(CASE WHEN amount > 0 THEN amount END), 2) AS avgPaid,
            ROUND(MEDIAN(amount), 2) AS median,
            ROUND(MAX(amount), 2) AS max
        FROM '{p}/salaries_by_agency.parquet'
        GROUP BY year, position_tier
        ORDER BY year, total DESC
    """).fetchdf())

    latest_yr = max(r["year"] for r in by_year)
    prev_yr = latest_yr - 1

    by_region = df_to_records(con.execute(f"""
        SELECT
            region,
            sector_group AS sector,
            COUNT(DISTINCT agency) AS agencies,
            COUNT(*) AS records,
            ROUND(SUM(amount), 2) AS totalAll,
            ROUND(SUM(CASE WHEN year = {latest_yr} THEN amount ELSE 0 END), 2) AS totalLatest,
            ROUND(AVG(CASE WHEN year = {latest_yr} THEN amount END), 2) AS avgLatest,
            ROUND(MEDIAN(CASE WHEN year = {latest_yr} THEN amount END), 2) AS medianLatest
        FROM '{p}/salaries_by_agency.parquet'
        WHERE region <> ''
        GROUP BY region, sector_group
        ORDER BY totalAll DESC
    """).fetchdf())

    top_cumulative = df_to_records(con.execute(f"""
        WITH base AS (
            SELECT
                CASE WHEN tin IS NOT NULL AND tin <> '' THEN 'TIN:' || tin ELSE 'NAME:' || name_normalized END AS pkey,
                tin, name, year, total_amount, basic_salary, allowances, bonus_incentives_benefits, discretionary_eme
            FROM '{p}/details_person_summary.parquet'
            WHERE total_amount IS NOT NULL
        ),
        ag AS (
            SELECT
                CASE WHEN tin IS NOT NULL AND tin <> '' THEN 'TIN:' || tin ELSE 'NAME:' || name_normalized END AS pkey,
                STRING_AGG(DISTINCT agency_acronym, '; ' ORDER BY agency_acronym) AS agencies,
                COUNT(DISTINCT agency_acronym) AS agencyCount
            FROM '{p}/details_position_breakdown.parquet'
            WHERE agency_acronym <> ''
            GROUP BY 1
        )
        SELECT
            ARG_MAX(b.name, b.year) AS name,
            COUNT(DISTINCT b.year) AS years,
            MIN(b.year) AS firstYear,
            MAX(b.year) AS lastYear,
            ROUND(SUM(b.total_amount), 2) AS total,
            ROUND(AVG(b.total_amount), 2) AS avgAnnual,
            ROUND(MAX(b.total_amount), 2) AS peakAmount,
            ARG_MAX(b.year, b.total_amount) AS peakYear,
            ROUND(SUM(COALESCE(b.basic_salary, 0)), 2) AS basic,
            ROUND(SUM(COALESCE(b.bonus_incentives_benefits, 0)), 2) AS bonuses,
            ROUND(SUM(COALESCE(b.discretionary_eme, 0)), 2) AS eme,
            ag.agencyCount,
            ag.agencies
        FROM base b
        LEFT JOIN ag USING (pkey)
        GROUP BY b.pkey, ag.agencyCount, ag.agencies
        ORDER BY total DESC
        LIMIT 300
    """).fetchdf())

    top_multi_board = df_to_records(con.execute(f"""
        SELECT
            year, name,
            COUNT(*) AS roles,
            COUNT(DISTINCT agency_acronym) AS agencyCount,
            SUM(CASE WHEN COALESCE(total_amount, 0) > 0 THEN 1 ELSE 0 END) AS paidRoles,
            ROUND(SUM(COALESCE(total_amount, 0)), 2) AS total,
            STRING_AGG(DISTINCT agency_acronym, '; ' ORDER BY agency_acronym) AS agencies
        FROM '{p}/details_position_breakdown.parquet'
        WHERE name <> ''
        GROUP BY year, name, tin
        HAVING COUNT(*) >= 5
        ORDER BY roles DESC, total DESC
        LIMIT 250
    """).fetchdf())

    top_eme_latest = df_to_records(con.execute(f"""
        SELECT
            sector_group AS sector,
            agency_acronym AS acronym,
            agency_name AS agency,
            COUNT(*) AS roles,
            ROUND(SUM(COALESCE(basic_salary, 0)), 2) AS basic,
            ROUND(SUM(COALESCE(allowances, 0)), 2) AS allowances,
            ROUND(SUM(COALESCE(bonus_incentives_benefits, 0)), 2) AS bonuses,
            ROUND(SUM(COALESCE(discretionary_eme, 0)), 2) AS eme,
            ROUND(SUM(COALESCE(total_amount, 0)), 2) AS total
        FROM '{p}/details_position_breakdown.parquet'
        WHERE year = {latest_yr} AND agency_acronym <> ''
        GROUP BY sector_group, agency_acronym, agency_name
        ORDER BY eme DESC
        LIMIT 50
    """).fetchdf())

    indirect_by_agency_yearly = df_to_records(con.execute(f"""
        SELECT
            year, mother_unit AS unit, agency_name AS agency, sector_group AS sector,
            COUNT(*) AS recipients,
            ROUND(SUM(COALESCE(peso, 0)), 2) AS peso,
            ROUND(SUM(COALESCE(us_dollar, 0)), 2) AS usd,
            ROUND(SUM(COALESCE(converted_amount, 0)), 2) AS convertedPhp,
            ROUND(SUM(COALESCE(total_amount, 0)), 2) AS totalPhp
        FROM '{p}/indirect_benefits_summary.parquet'
        GROUP BY year, mother_unit, agency_name, sector_group
        ORDER BY year DESC, totalPhp DESC
    """).fetchdf())

    indirect_top_latest = df_to_records(con.execute(f"""
        SELECT
            rank_no AS rank, name, mother_unit AS unit, agency_name AS agency,
            ROUND(COALESCE(provident_fund_peso, 0), 2) AS providentPhp,
            ROUND(COALESCE(overseas_allowance_usd, 0), 2) AS overseasUsd,
            ROUND(COALESCE(post_allowance_usd, 0), 2) AS postUsd,
            ROUND(COALESCE(quarters_allowance_usd, 0), 2) AS quartersUsd,
            ROUND(COALESCE(subsistence_allowance_usd, 0), 2) AS subsistenceUsd,
            ROUND(COALESCE(total_peso, 0), 2) AS totalPeso,
            ROUND(COALESCE(total_usd, 0), 2) AS totalUsd,
            ROUND(COALESCE(grand_total, 0), 2) AS grandTotalPhp
        FROM '{p}/indirect_benefits_details.parquet'
        WHERE year = {latest_yr}
        ORDER BY grand_total DESC
        LIMIT 100
    """).fetchdf())

    private_sector = df_to_records(con.execute(f"""
        SELECT
            year,
            COUNT(*) AS appointments,
            COUNT(DISTINCT name_normalized) AS uniqueIndividuals,
            COUNT(DISTINCT affiliation) AS distinctBoards
        FROM '{p}/annex_private_sector.parquet'
        GROUP BY year
        ORDER BY year
    """).fetchdf())

    overview = {
        "years": [r["year"] for r in by_year],
        "latestYear": latest_yr,
        "byYear": by_year,
        "bySector": by_sector,
        "bySectorYearly": by_sector_yearly,
        "byTierYearly": by_tier_yearly,
        "byRegion": by_region,
        "topCumulative": top_cumulative,
        "topMultiBoard": top_multi_board,
        "topEmeLatest": top_eme_latest,
        "indirectByAgencyYearly": indirect_by_agency_yearly,
        "indirectTopLatest": indirect_top_latest,
        "privateSectorYearly": private_sector,
    }
    write_json(overview, os.path.join(out, "overview.json"))

    # 2. Departments JSON (all agencies with yearly series!)
    dept_summary = df_to_records(con.execute(f"""
        WITH yr_agg AS (
            SELECT sector_group, agency, year, COUNT(*) AS officials,
                   SUM(amount) AS total, AVG(amount) AS avg_pay
            FROM '{p}/salaries_by_agency.parquet'
            GROUP BY sector_group, agency, year
        ),
        latest AS (
            SELECT agency,
                   MAX(CASE WHEN year = {latest_yr} THEN total END) AS payoutLatest,
                   MAX(CASE WHEN year = {prev_yr} THEN total END) AS payoutPrev,
                   MAX(CASE WHEN year = {latest_yr} THEN officials END) AS officialsLatest,
                   MAX(CASE WHEN year = {latest_yr} THEN avg_pay END) AS avgLatest
            FROM yr_agg GROUP BY agency
        )
        SELECT
            a.sector_group AS sector,
            MAX(a.region) AS region,
            a.agency,
            COUNT(DISTINCT a.year) AS yearsReported,
            MIN(a.year) AS firstYear,
            MAX(a.year) AS lastYear,
            COUNT(*) AS totalRecords,
            ROUND(SUM(a.amount), 2) AS totalAll,
            ROUND(AVG(a.amount), 2) AS avgAll,
            ROUND(MEDIAN(a.amount), 2) AS medianAll,
            ROUND(MAX(a.amount), 2) AS maxPay,
            ARG_MAX(a.name, a.amount) AS topEarnerAll,
            l.officialsLatest,
            ROUND(l.payoutLatest, 2) AS payoutLatest,
            ROUND(l.avgLatest, 2) AS avgLatest,
            ROUND(100.0 * (l.payoutLatest - l.payoutPrev) / NULLIF(l.payoutPrev, 0), 1) AS yoyPct
        FROM '{p}/salaries_by_agency.parquet' a
        LEFT JOIN latest l USING (agency)
        GROUP BY a.sector_group, a.agency, l.officialsLatest, l.payoutLatest, l.payoutPrev, l.avgLatest
        ORDER BY totalAll DESC
    """).fetchdf())

    dept_yearly_df = con.execute(f"""
        SELECT agency, year, COUNT(*) AS officials, ROUND(SUM(amount), 2) AS total, ROUND(AVG(amount), 2) AS avg
        FROM '{p}/salaries_by_agency.parquet'
        GROUP BY agency, year
        ORDER BY agency, year
    """).fetchdf()
    series_map = {}
    for ag, yr, off, tot, avg in dept_yearly_df.itertuples(index=False, name=None):
        series_map.setdefault(ag, []).append([int(yr), int(off), float(tot), float(avg)])

    for d in dept_summary:
        d["series"] = series_map.get(d["agency"], [])

    write_json(dept_summary, os.path.join(out, "departments.json"))

    # 3. Per-Year JSON files (compact arrays for fast loading + zero-lag browser filtering!)
    all_years = [r["year"] for r in by_year]
    for yr in all_years:
        if yr == 2002:
            off_df = con.execute(f"""
                WITH p2 AS (
                    SELECT name_normalized,
                           ANY_VALUE(position) AS pos,
                           ANY_VALUE(agency) AS ag,
                           ANY_VALUE(sector_group) AS sec,
                           ANY_VALUE(position_tier) AS tier
                    FROM '{p}/cy2002_details.parquet'
                    GROUP BY name_normalized
                )
                SELECT
                    r.rank_no, r.name, COALESCE(p2.ag, '') AS mother_unit,
                    COALESCE(p2.ag, '') AS agency_name, COALESCE(p2.sec, 'Unknown') AS sector_group,
                    COALESCE(p2.pos, '') AS pos, COALESCE(p2.tier, 'Other') AS tier,
                    1 AS pos_cnt, ROUND(r.amount, 2) AS total,
                    NULL AS basic, NULL AS pera, NULL AS allowances, NULL AS bonuses,
                    NULL AS others, NULL AS prior_adj, NULL AS eme, NULL AS ib_peso, NULL AS ib_usd,
                    NULL AS cif
                FROM '{p}/officials_ranked.parquet' r
                LEFT JOIN p2 USING (name_normalized)
                WHERE r.year = 2002
                ORDER BY r.amount DESC
            """).fetchdf()
            ag_df = pd.DataFrame(columns=["sector", "region", "agency", "name", "position", "tier", "amount"])
        else:
            off_df = con.execute(f"""
                WITH pos AS (
                    SELECT
                        name_normalized,
                        COUNT(*) AS pos_cnt,
                        ARG_MAX(position, COALESCE(total_amount, 0)) AS pos,
                        ARG_MAX(position_tier, COALESCE(total_amount, 0)) AS tier
                    FROM '{p}/details_position_breakdown.parquet'
                    WHERE year = {yr}
                    GROUP BY name_normalized
                )
                SELECT
                    r.rank_no,
                    r.name,
                    r.mother_unit,
                    r.agency_name,
                    r.sector_group,
                    COALESCE(pos.pos, '') AS pos,
                    COALESCE(pos.tier, 'Other') AS tier,
                    COALESCE(pos.pos_cnt, 1) AS pos_cnt,
                    ROUND(r.amount, 2) AS total,
                    ROUND(d.basic_salary, 2) AS basic,
                    ROUND(d.pera_adcom_honorarium, 2) AS pera,
                    ROUND(d.allowances, 2) AS allowances,
                    ROUND(d.bonus_incentives_benefits, 2) AS bonuses,
                    ROUND(d.others, 2) AS others,
                    ROUND(d.prior_years_adjustment, 2) AS prior_adj,
                    ROUND(d.discretionary_eme, 2) AS eme,
                    ROUND(d.indirect_benefits_peso, 2) AS ib_peso,
                    ROUND(d.indirect_benefits_dollar, 2) AS ib_usd,
                    ROUND(d.confidential_intelligence_fund, 2) AS cif
                FROM '{p}/officials_ranked.parquet' r
                LEFT JOIN (
                    SELECT name_normalized,
                           MAX(basic_salary) AS basic_salary,
                           MAX(pera_adcom_honorarium) AS pera_adcom_honorarium,
                           MAX(allowances) AS allowances,
                           MAX(bonus_incentives_benefits) AS bonus_incentives_benefits,
                           MAX(others) AS others,
                           MAX(prior_years_adjustment) AS prior_years_adjustment,
                           MAX(discretionary_eme) AS discretionary_eme,
                           MAX(indirect_benefits_peso) AS indirect_benefits_peso,
                           MAX(indirect_benefits_dollar) AS indirect_benefits_dollar,
                           MAX(confidential_intelligence_fund) AS confidential_intelligence_fund
                    FROM '{p}/details_person_summary.parquet'
                    WHERE year = {yr}
                    GROUP BY name_normalized
                ) d USING (name_normalized)
                LEFT JOIN pos USING (name_normalized)
                WHERE r.year = {yr}
                ORDER BY r.amount DESC
            """).fetchdf()

            ag_df = con.execute(f"""
                SELECT sector_group AS sector, region, agency, name, position, position_tier AS tier, ROUND(amount, 2) AS amount
                FROM '{p}/salaries_by_agency.parquet'
                WHERE year = {yr}
                ORDER BY agency, amount DESC
            """).fetchdf()

        # Store as compact positional arrays with schema keys to minimize JSON size & parse time!
        yr_payload = {
            "year": yr,
            "officialCols": [
                "rank", "name", "unit", "agency", "sector", "position", "tier",
                "posCount", "total", "basic", "pera", "allowances", "bonuses",
                "others", "priorAdj", "eme", "ibPeso", "ibUsd", "cif",
            ],
            "officials": [[clean_val(x) for x in row] for row in off_df.itertuples(index=False, name=None)],
            "agencyCols": ["sector", "region", "agency", "name", "position", "tier", "amount"],
            "agencyRows": [[clean_val(x) for x in row] for row in ag_df.itertuples(index=False, name=None)],
        }
        write_json(yr_payload, os.path.join(out, "years", f"{yr}.json"))

    print(f"\nDONE! Exported all web JSON bundles in {time.time() - t0:.2f}s.", flush=True)


if __name__ == "__main__":
    main()
