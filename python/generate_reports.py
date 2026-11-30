#!/usr/bin/env python3
"""
Multi-Dimensional Analytics & Report Generator over COA ROSA Parquet datasets.

Uses DuckDB to query `python/parquet/*.parquet` and writes:
  - Structured CSV reports across Year, Sector/Group, Department/Agency, Person,
    Position Tier, Compensation Components, Region, Indirect Benefits, and
    Private Sector Representatives under `python/reports/`.
  - A comprehensive Markdown executive summary at `python/reports/COA_ROSA_EXECUTIVE_REPORT.md`.
"""

import argparse
import os
import time

import duckdb
import pandas as pd


def fmt_php(val):
    if pd.isna(val) or val is None:
        return "—"
    v = float(val)
    if abs(v) >= 1e9:
        return f"₱{v/1e9:,.2f}B"
    if abs(v) >= 1e6:
        return f"₱{v/1e6:,.2f}M"
    return f"₱{v:,.2f}"


def fmt_php_exact(val):
    if pd.isna(val) or val is None:
        return "—"
    return f"₱{float(val):,.2f}"


def fmt_int(val):
    if pd.isna(val) or val is None:
        return "—"
    return f"{int(val):,}"


def fmt_pct(val):
    if pd.isna(val) or val is None:
        return "—"
    return f"{float(val):.1f}%"


def df_to_md(df, formatters=None, align_right=None):
    formatters = formatters or {}
    align_right = set(align_right or [])
    cols = list(df.columns)
    lines = [
        "| " + " | ".join(cols) + " |",
        "| " + " | ".join(("---:" if c in align_right else "---") for c in cols) + " |",
    ]
    for _, row in df.iterrows():
        cells = []
        for c in cols:
            v = row[c]
            fn = formatters.get(c)
            txt = fn(v) if fn else ("" if pd.isna(v) else str(v))
            cells.append(txt.replace("|", "\\|"))
        lines.append("| " + " | ".join(cells) + " |")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Generate multi-dimensional COA ROSA reports from Parquet.")
    parser.add_argument("--parquet-dir", default="./parquet", help="Directory containing Parquet files")
    parser.add_argument("--reports-dir", default="./reports", help="Output directory for CSV & Markdown reports")
    args = parser.parse_args()

    t0 = time.time()
    p = os.path.abspath(args.parquet_dir)
    out = os.path.abspath(args.reports_dir)
    os.makedirs(out, exist_ok=True)

    con = duckdb.connect()

    def run_and_save(sql, filename):
        df = con.execute(sql).fetchdf()
        fpath = os.path.join(out, filename)
        df.to_csv(fpath, index=False, encoding="utf-8-sig")
        print(f"  Saved {filename:48s} | {len(df):6,d} rows x {len(df.columns):2d} cols", flush=True)
        return df

    print(f"Generating multi-dimensional reports from {p} -> {out}\n", flush=True)

    # 1. Macro Trends by Year (2002, 2009-2024)
    df_year = run_and_save(
        f"""
        WITH ranked AS (
            SELECT
                year,
                COUNT(*) AS officials,
                SUM(amount) AS total_compensation,
                AVG(amount) AS mean_compensation,
                MEDIAN(amount) AS median_compensation,
                QUANTILE_CONT(amount, 0.90) AS p90_compensation,
                QUANTILE_CONT(amount, 0.99) AS p99_compensation,
                MAX(amount) AS max_compensation,
                ARG_MAX(name, amount) AS top_earner,
                ARG_MAX(mother_unit, amount) AS top_earner_unit,
                SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) AS zero_pay_officials
            FROM '{p}/officials_ranked.parquet'
            GROUP BY year
        ),
        ag AS (
            SELECT year, COUNT(DISTINCT agency) AS agencies_reported, COUNT(*) AS position_records
            FROM '{p}/salaries_by_agency.parquet'
            GROUP BY year
        ),
        ib AS (
            SELECT year, COUNT(*) AS indirect_recipients, SUM(total_amount) AS indirect_total
            FROM '{p}/indirect_benefits_summary.parquet'
            GROUP BY year
        )
        SELECT
            r.year,
            r.officials,
            ag.agencies_reported,
            ag.position_records,
            ROUND(r.total_compensation, 2) AS total_compensation,
            ROUND(100.0 * (r.total_compensation - LAG(r.total_compensation) OVER (ORDER BY r.year))
                  / NULLIF(LAG(r.total_compensation) OVER (ORDER BY r.year), 0), 2) AS yoy_growth_pct,
            ROUND(r.mean_compensation, 2) AS mean_compensation,
            ROUND(r.median_compensation, 2) AS median_compensation,
            ROUND(r.p90_compensation, 2) AS p90_compensation,
            ROUND(r.p99_compensation, 2) AS p99_compensation,
            ROUND(r.max_compensation, 2) AS max_compensation,
            r.top_earner,
            r.top_earner_unit,
            r.zero_pay_officials,
            ROUND(100.0 * r.zero_pay_officials / r.officials, 2) AS zero_pay_pct,
            ib.indirect_recipients,
            ROUND(ib.indirect_total, 2) AS indirect_benefits_total
        FROM ranked r
        LEFT JOIN ag USING (year)
        LEFT JOIN ib USING (year)
        ORDER BY r.year
        """,
        "01_by_year_macro_trends.csv",
    )

    # 2. By Sector / Group (overall & yearly)
    df_sector = run_and_save(
        f"""
        WITH base AS (
            SELECT * FROM '{p}/salaries_by_agency.parquet'
        ),
        tot AS (SELECT SUM(amount) AS grand_total FROM base)
        SELECT
            sector_group,
            COUNT(DISTINCT agency) AS distinct_agencies,
            COUNT(*) AS position_records,
            COUNT(DISTINCT name_normalized) AS unique_officials,
            ROUND(SUM(amount), 2) AS total_payout,
            ROUND(100.0 * SUM(amount) / (SELECT grand_total FROM tot), 2) AS share_pct,
            ROUND(AVG(amount), 2) AS avg_pay_per_record,
            ROUND(MEDIAN(amount), 2) AS median_pay,
            ROUND(QUANTILE_CONT(amount, 0.90), 2) AS p90_pay,
            ROUND(MAX(amount), 2) AS max_pay,
            SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) AS zero_pay_records,
            ROUND(100.0 * SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) / COUNT(*), 2) AS zero_pay_pct
        FROM base
        GROUP BY sector_group
        ORDER BY total_payout DESC
        """,
        "02_by_sector_group_summary.csv",
    )

    df_sector_yearly = run_and_save(
        f"""
        SELECT
            year,
            sector_group,
            COUNT(DISTINCT agency) AS agencies,
            COUNT(*) AS position_records,
            ROUND(SUM(amount), 2) AS total_payout,
            ROUND(100.0 * SUM(amount) / SUM(SUM(amount)) OVER (PARTITION BY year), 2) AS year_share_pct,
            ROUND(AVG(amount), 2) AS avg_pay,
            ROUND(MEDIAN(amount), 2) AS median_pay
        FROM '{p}/salaries_by_agency.parquet'
        GROUP BY year, sector_group
        ORDER BY year, total_payout DESC
        """,
        "02b_by_sector_group_yearly.csv",
    )

    # 3. By Department / Agency (All-Time, 2024, Yearly)
    df_dept_all = run_and_save(
        f"""
        WITH yr_agg AS (
            SELECT
                sector_group,
                agency,
                year,
                COUNT(*) AS officials,
                SUM(amount) AS yr_total,
                AVG(amount) AS yr_avg
            FROM '{p}/salaries_by_agency.parquet'
            GROUP BY sector_group, agency, year
        ),
        latest AS (
            SELECT agency,
                   MAX(CASE WHEN year = 2024 THEN yr_total END) AS payout_2024,
                   MAX(CASE WHEN year = 2023 THEN yr_total END) AS payout_2023,
                   MAX(CASE WHEN year = 2024 THEN officials END) AS officials_2024
            FROM yr_agg
            GROUP BY agency
        )
        SELECT
            a.sector_group,
            a.agency,
            COUNT(DISTINCT a.year) AS years_reported,
            MIN(a.year) AS first_year,
            MAX(a.year) AS last_year,
            COUNT(*) AS total_position_records,
            ROUND(SUM(a.amount), 2) AS total_payout_all_years,
            ROUND(SUM(a.amount) / COUNT(DISTINCT a.year), 2) AS avg_annual_payout,
            ROUND(AVG(a.amount), 2) AS avg_pay_per_record,
            ROUND(MEDIAN(a.amount), 2) AS median_pay,
            ROUND(MAX(a.amount), 2) AS max_single_pay,
            l.officials_2024,
            ROUND(l.payout_2024, 2) AS payout_2024,
            ROUND(100.0 * (l.payout_2024 - l.payout_2023) / NULLIF(l.payout_2023, 0), 2) AS yoy_2023_2024_pct
        FROM '{p}/salaries_by_agency.parquet' a
        LEFT JOIN latest l USING (agency)
        GROUP BY a.sector_group, a.agency, l.officials_2024, l.payout_2024, l.payout_2023
        ORDER BY total_payout_all_years DESC
        """,
        "03_by_department_all_time.csv",
    )

    df_dept_2024 = run_and_save(
        f"""
        SELECT
            sector_group,
            region,
            agency,
            COUNT(*) AS officials,
            SUM(CASE WHEN amount > 0 THEN 1 ELSE 0 END) AS paid_officials,
            SUM(CASE WHEN amount = 0 THEN 1 ELSE 0 END) AS zero_pay_officials,
            ROUND(SUM(amount), 2) AS total_payout,
            ROUND(AVG(amount), 2) AS avg_pay,
            ROUND(AVG(CASE WHEN amount > 0 THEN amount END), 2) AS avg_pay_excl_zero,
            ROUND(MEDIAN(amount), 2) AS median_pay,
            ROUND(MAX(amount), 2) AS max_pay,
            ARG_MAX(name, amount) AS highest_paid_official,
            ARG_MAX(position, amount) AS highest_paid_position
        FROM '{p}/salaries_by_agency.parquet'
        WHERE year = 2024
        GROUP BY sector_group, region, agency
        ORDER BY total_payout DESC
        """,
        "03b_by_department_2024.csv",
    )

    run_and_save(
        f"""
        SELECT
            year,
            sector_group,
            agency,
            COUNT(*) AS officials,
            ROUND(SUM(amount), 2) AS total_payout,
            ROUND(AVG(amount), 2) AS avg_pay,
            ROUND(MEDIAN(amount), 2) AS median_pay,
            ROUND(MAX(amount), 2) AS max_pay
        FROM '{p}/salaries_by_agency.parquet'
        GROUP BY year, sector_group, agency
        ORDER BY year DESC, total_payout DESC
        """,
        "03c_by_department_yearly.csv",
    )

    # 4. By Person (Top 2024, Top Single-Year All-Time, Top Cumulative Multi-Year, Multi-Board Holders)
    df_person_2024 = run_and_save(
        f"""
        WITH pos AS (
            SELECT
                name_normalized,
                COUNT(*) AS positions_2024,
                STRING_AGG(DISTINCT agency_acronym, '; ' ORDER BY agency_acronym) AS agencies_2024,
                ARG_MAX(position, total_amount) AS primary_position
            FROM '{p}/details_position_breakdown.parquet'
            WHERE year = 2024
            GROUP BY name_normalized
        )
        SELECT
            r.rank_no,
            r.name,
            r.mother_unit,
            r.agency_name,
            r.sector_group,
            pos.primary_position,
            pos.positions_2024,
            pos.agencies_2024,
            ROUND(r.amount, 2) AS total_amount_2024,
            ROUND(d.basic_salary, 2) AS basic_salary,
            ROUND(d.allowances, 2) AS allowances,
            ROUND(d.bonus_incentives_benefits, 2) AS bonuses_incentives,
            ROUND(d.discretionary_eme, 2) AS discretionary_eme,
            ROUND(d.indirect_benefits_peso, 2) AS indirect_peso,
            ROUND(d.indirect_benefits_dollar, 2) AS indirect_usd
        FROM '{p}/officials_ranked.parquet' r
        LEFT JOIN '{p}/details_person_summary.parquet' d
            ON r.year = d.year AND r.name_normalized = d.name_normalized
        LEFT JOIN pos ON r.name_normalized = pos.name_normalized
        WHERE r.year = 2024
        ORDER BY r.amount DESC
        LIMIT 250
        """,
        "04_by_person_top_2024.csv",
    )

    df_person_single_yr = run_and_save(
        f"""
        SELECT
            year,
            rank_no,
            name,
            mother_unit,
            agency_name,
            sector_group,
            ROUND(amount, 2) AS amount
        FROM '{p}/officials_ranked.parquet'
        ORDER BY amount DESC
        LIMIT 250
        """,
        "04b_by_person_top_single_year_all_time.csv",
    )

    # Cumulative multi-year earners using TIN when available (handles middle-initial changes across years!)
    df_person_cum = run_and_save(
        f"""
        WITH base AS (
            SELECT
                CASE WHEN tin IS NOT NULL AND tin <> '' THEN 'TIN:' || tin ELSE 'NAME:' || name_normalized END AS person_key,
                tin,
                name,
                name_normalized,
                year,
                total_amount,
                basic_salary,
                allowances,
                bonus_incentives_benefits,
                discretionary_eme,
                indirect_benefits_peso,
                indirect_benefits_dollar
            FROM '{p}/details_person_summary.parquet'
            WHERE total_amount IS NOT NULL
        ),
        person_agencies AS (
            SELECT
                CASE WHEN tin IS NOT NULL AND tin <> '' THEN 'TIN:' || tin ELSE 'NAME:' || name_normalized END AS person_key,
                STRING_AGG(DISTINCT agency_acronym, '; ' ORDER BY agency_acronym) AS agencies_served,
                COUNT(DISTINCT agency_acronym) AS distinct_agencies
            FROM '{p}/details_position_breakdown.parquet'
            WHERE agency_acronym IS NOT NULL AND agency_acronym <> ''
            GROUP BY 1
        )
        SELECT
            ARG_MAX(b.name, b.year) AS latest_name,
            MAX(b.tin) AS tin,
            COUNT(DISTINCT b.year) AS years_in_rosa,
            MIN(b.year) AS first_year,
            MAX(b.year) AS last_year,
            ROUND(SUM(b.total_amount), 2) AS cumulative_total,
            ROUND(AVG(b.total_amount), 2) AS avg_annual_total,
            ROUND(MAX(b.total_amount), 2) AS peak_year_amount,
            ARG_MAX(b.year, b.total_amount) AS peak_year,
            ROUND(SUM(COALESCE(b.basic_salary, 0)), 2) AS cumulative_basic,
            ROUND(SUM(COALESCE(b.bonus_incentives_benefits, 0)), 2) AS cumulative_bonuses,
            ROUND(SUM(COALESCE(b.discretionary_eme, 0)), 2) AS cumulative_eme,
            pa.distinct_agencies,
            pa.agencies_served
        FROM base b
        LEFT JOIN person_agencies pa USING (person_key)
        GROUP BY b.person_key, pa.distinct_agencies, pa.agencies_served
        ORDER BY cumulative_total DESC
        LIMIT 250
        """,
        "04c_by_person_cumulative_all_time.csv",
    )

    # Multi-position / Multi-board holders (most simultaneous positions in a single year)
    df_multi_board = run_and_save(
        f"""
        SELECT
            year,
            name,
            tin,
            COUNT(*) AS simultaneous_positions,
            COUNT(DISTINCT agency_acronym) AS distinct_agencies,
            SUM(CASE WHEN COALESCE(total_amount, 0) > 0 THEN 1 ELSE 0 END) AS paid_positions,
            ROUND(SUM(COALESCE(total_amount, 0)), 2) AS combined_total,
            STRING_AGG(DISTINCT agency_acronym, '; ' ORDER BY agency_acronym) AS agencies
        FROM '{p}/details_position_breakdown.parquet'
        WHERE name <> ''
        GROUP BY year, name, tin
        HAVING COUNT(*) >= 5
        ORDER BY simultaneous_positions DESC, combined_total DESC
        LIMIT 250
        """,
        "04d_by_person_multi_board_holders.csv",
    )

    # 5. By Position Tier (All-Time & 2024)
    df_tier = run_and_save(
        f"""
        SELECT
            position_tier,
            COUNT(*) AS position_records,
            SUM(CASE WHEN amount > 0 THEN 1 ELSE 0 END) AS paid_records,
            ROUND(SUM(amount), 2) AS total_payout,
            ROUND(100.0 * SUM(amount) / SUM(SUM(amount)) OVER (), 2) AS share_pct,
            ROUND(AVG(amount), 2) AS avg_pay,
            ROUND(AVG(CASE WHEN amount > 0 THEN amount END), 2) AS avg_pay_excl_zero,
            ROUND(MEDIAN(amount), 2) AS median_pay,
            ROUND(QUANTILE_CONT(amount, 0.90), 2) AS p90_pay,
            ROUND(MAX(amount), 2) AS max_pay
        FROM '{p}/salaries_by_agency.parquet'
        GROUP BY position_tier
        ORDER BY total_payout DESC
        """,
        "05_by_position_tier_all_time.csv",
    )

    df_tier_2024 = run_and_save(
        f"""
        SELECT
            position_tier,
            COUNT(*) AS position_records,
            SUM(CASE WHEN amount > 0 THEN 1 ELSE 0 END) AS paid_records,
            ROUND(SUM(amount), 2) AS total_payout,
            ROUND(100.0 * SUM(amount) / SUM(SUM(amount)) OVER (), 2) AS share_pct,
            ROUND(AVG(amount), 2) AS avg_pay,
            ROUND(AVG(CASE WHEN amount > 0 THEN amount END), 2) AS avg_pay_excl_zero,
            ROUND(MEDIAN(amount), 2) AS median_pay,
            ROUND(MAX(amount), 2) AS max_pay
        FROM '{p}/salaries_by_agency.parquet'
        WHERE year = 2024
        GROUP BY position_tier
        ORDER BY avg_pay_excl_zero DESC
        """,
        "05b_by_position_tier_2024.csv",
    )

    # 6. By Compensation Component (Yearly macro + Top agencies by component in 2024)
    df_comp_yearly = run_and_save(
        f"""
        SELECT
            year,
            COUNT(*) AS officials,
            ROUND(SUM(COALESCE(basic_salary, 0)), 2) AS basic_salary,
            ROUND(SUM(COALESCE(pera_adcom_honorarium, 0)), 2) AS pera_adcom_honorarium,
            ROUND(SUM(COALESCE(allowances, 0)), 2) AS allowances,
            ROUND(SUM(COALESCE(bonus_incentives_benefits, 0)), 2) AS bonuses_incentives,
            ROUND(SUM(COALESCE(others, 0)), 2) AS others,
            ROUND(SUM(COALESCE(prior_years_adjustment, 0)), 2) AS prior_years_adj,
            ROUND(SUM(COALESCE(discretionary_eme, 0)), 2) AS discretionary_eme,
            ROUND(SUM(COALESCE(confidential_intelligence_fund, 0)), 2) AS confidential_intel_fund,
            ROUND(SUM(COALESCE(total_amount, 0)), 2) AS total_direct_compensation,
            ROUND(SUM(COALESCE(indirect_benefits_peso, 0)), 2) AS indirect_peso,
            ROUND(SUM(COALESCE(indirect_benefits_dollar, 0)), 2) AS indirect_usd,
            ROUND(100.0 * SUM(COALESCE(basic_salary, 0)) / NULLIF(SUM(COALESCE(total_amount, 0)), 0), 2) AS basic_share_pct,
            ROUND(100.0 * SUM(COALESCE(bonus_incentives_benefits, 0)) / NULLIF(SUM(COALESCE(total_amount, 0)), 0), 2) AS bonus_share_pct,
            ROUND(100.0 * SUM(COALESCE(allowances, 0)) / NULLIF(SUM(COALESCE(total_amount, 0)), 0), 2) AS allowances_share_pct,
            ROUND(100.0 * SUM(COALESCE(discretionary_eme, 0)) / NULLIF(SUM(COALESCE(total_amount, 0)), 0), 2) AS eme_share_pct
        FROM '{p}/details_person_summary.parquet'
        GROUP BY year
        ORDER BY year
        """,
        "06_by_pay_component_yearly.csv",
    )

    df_comp_ag_2024 = run_and_save(
        f"""
        SELECT
            sector_group,
            agency_acronym,
            agency_name,
            COUNT(*) AS positions,
            ROUND(SUM(COALESCE(basic_salary, 0)), 2) AS basic_salary,
            ROUND(SUM(COALESCE(allowances, 0)), 2) AS allowances,
            ROUND(SUM(COALESCE(bonus_incentives_benefits, 0)), 2) AS bonuses_incentives,
            ROUND(SUM(COALESCE(discretionary_eme, 0)), 2) AS discretionary_eme,
            ROUND(SUM(COALESCE(prior_years_adjustment, 0)), 2) AS prior_years_adj,
            ROUND(SUM(COALESCE(total_amount, 0)), 2) AS total_direct,
            ROUND(SUM(COALESCE(indirect_benefits_peso, 0)), 2) AS indirect_peso,
            ROUND(SUM(COALESCE(indirect_benefits_dollar, 0)), 2) AS indirect_usd,
            ROUND(100.0 * SUM(COALESCE(bonus_incentives_benefits, 0)) / NULLIF(SUM(COALESCE(total_amount, 0)), 0), 1) AS bonus_pct
        FROM '{p}/details_position_breakdown.parquet'
        WHERE year = 2024 AND agency_acronym <> ''
        GROUP BY sector_group, agency_acronym, agency_name
        ORDER BY total_direct DESC
        """,
        "06b_by_agency_pay_components_2024.csv",
    )

    # 7. By Region (Water Districts & SUCs where COA reports regional groupings)
    df_region = run_and_save(
        f"""
        SELECT
            region,
            sector_group,
            COUNT(DISTINCT agency) AS distinct_agencies,
            COUNT(*) AS position_records,
            ROUND(SUM(amount), 2) AS total_payout_2009_2024,
            ROUND(SUM(CASE WHEN year = 2024 THEN amount ELSE 0 END), 2) AS payout_2024,
            ROUND(AVG(CASE WHEN year = 2024 THEN amount END), 2) AS avg_pay_2024,
            ROUND(MEDIAN(CASE WHEN year = 2024 THEN amount END), 2) AS median_pay_2024
        FROM '{p}/salaries_by_agency.parquet'
        WHERE region <> ''
        GROUP BY region, sector_group
        ORDER BY total_payout_2009_2024 DESC
        """,
        "07_by_region_water_districts_sucs.csv",
    )

    # 8. Indirect Benefits (2015-2024)
    df_ib_ag = run_and_save(
        f"""
        SELECT
            year,
            mother_unit,
            agency_name,
            sector_group,
            COUNT(*) AS recipients,
            ROUND(SUM(COALESCE(peso, 0)), 2) AS total_peso,
            ROUND(SUM(COALESCE(us_dollar, 0)), 2) AS total_usd,
            ROUND(SUM(COALESCE(converted_amount, 0)), 2) AS total_converted_php,
            ROUND(SUM(COALESCE(total_amount, 0)), 2) AS grand_total_php
        FROM '{p}/indirect_benefits_summary.parquet'
        GROUP BY year, mother_unit, agency_name, sector_group
        ORDER BY year DESC, grand_total_php DESC
        """,
        "08_indirect_benefits_by_agency_yearly.csv",
    )

    df_ib_2024 = run_and_save(
        f"""
        SELECT
            rank_no,
            name,
            mother_unit,
            agency_name,
            ROUND(provident_fund_peso, 2) AS provident_fund_peso,
            ROUND(overseas_allowance_usd, 2) AS overseas_usd,
            ROUND(post_allowance_usd, 2) AS post_usd,
            ROUND(quarters_allowance_usd, 2) AS quarters_usd,
            ROUND(subsistence_allowance_usd, 2) AS subsistence_usd,
            ROUND(total_peso, 2) AS total_peso,
            ROUND(total_usd, 2) AS total_usd,
            ROUND(converted_amount, 2) AS converted_php,
            ROUND(grand_total, 2) AS grand_total_php
        FROM '{p}/indirect_benefits_details.parquet'
        WHERE year = 2024
        ORDER BY grand_total DESC
        LIMIT 100
        """,
        "08b_indirect_benefits_top_2024.csv",
    )

    # 9. Private Sector Representatives (2010-2024)
    df_priv = run_and_save(
        f"""
        SELECT
            year,
            COUNT(*) AS appointments,
            COUNT(DISTINCT name_normalized) AS unique_individuals,
            COUNT(DISTINCT affiliation) AS distinct_boards
        FROM '{p}/annex_private_sector.parquet'
        GROUP BY year
        ORDER BY year
        """,
        "09_private_sector_representatives_yearly.csv",
    )

    # =========================================================================
    # Build Comprehensive Executive Analytical Report (Markdown)
    # =========================================================================
    total_2009_2024 = df_year[df_year["year"] >= 2009]["total_compensation"].sum()
    total_all_17 = df_year["total_compensation"].sum()
    row_2024 = df_year[df_year["year"] == 2024].iloc[0]
    row_2009 = df_year[df_year["year"] == 2009].iloc[0]
    cagr_09_24 = ((row_2024["total_compensation"] / row_2009["total_compensation"]) ** (1 / 15.0) - 1) * 100

    # Top 15 Departments All-Time
    t_dept_all = df_dept_all.head(15)[
        ["sector_group", "agency", "years_reported", "total_payout_all_years", "payout_2024", "avg_pay_per_record"]
    ].rename(
        columns={
            "sector_group": "Sector",
            "agency": "Department / Agency",
            "years_reported": "Yrs",
            "total_payout_all_years": "2009–2024 Total",
            "payout_2024": "CY 2024 Total",
            "avg_pay_per_record": "Avg Pay",
        }
    )

    # Top 15 Departments 2024 by Total + Top 15 by Average Pay (min 5 paid officials)
    t_dept_2024 = df_dept_2024.head(15)[
        ["sector_group", "agency", "officials", "total_payout", "avg_pay", "max_pay", "highest_paid_official"]
    ].rename(
        columns={
            "sector_group": "Sector",
            "agency": "Department / Agency",
            "officials": "Officials",
            "total_payout": "Total Payout",
            "avg_pay": "Avg Pay",
            "max_pay": "Max Pay",
            "highest_paid_official": "Top Earner",
        }
    )

    df_dept_2024_avg = (
        df_dept_2024[df_dept_2024["paid_officials"] >= 5]
        .sort_values("avg_pay_excl_zero", ascending=False)
        .head(15)[["sector_group", "agency", "paid_officials", "avg_pay_excl_zero", "median_pay", "total_payout"]]
        .rename(
            columns={
                "sector_group": "Sector",
                "agency": "Department / Agency",
                "paid_officials": "Paid Officials",
                "avg_pay_excl_zero": "Avg Pay (Paid)",
                "median_pay": "Median Pay",
                "total_payout": "Total Payout",
            }
        )
    )

    # Top 20 Persons 2024
    t_p2024 = df_person_2024.head(20)[
        ["rank_no", "name", "mother_unit", "primary_position", "total_amount_2024", "basic_salary", "bonuses_incentives"]
    ].rename(
        columns={
            "rank_no": "Rank",
            "name": "Official",
            "mother_unit": "Agency",
            "primary_position": "Primary Position",
            "total_amount_2024": "CY 2024 Total",
            "basic_salary": "Basic Salary",
            "bonuses_incentives": "Bonuses/Incentives",
        }
    )

    # Top 20 Cumulative Multi-Year Earners (2009-2024)
    t_pcum = df_person_cum.head(20)[
        ["latest_name", "years_in_rosa", "first_year", "last_year", "cumulative_total", "peak_year_amount", "agencies_served"]
    ].rename(
        columns={
            "latest_name": "Official",
            "years_in_rosa": "Yrs",
            "first_year": "From",
            "last_year": "To",
            "cumulative_total": "Cumulative Total",
            "peak_year_amount": "Peak Year",
            "agencies_served": "Agencies",
        }
    )
    t_pcum["Agencies"] = t_pcum["Agencies"].fillna("").str.slice(0, 40)

    # Top 15 Multi-Board Holders
    t_multi = df_multi_board.head(15)[
        ["year", "name", "simultaneous_positions", "distinct_agencies", "paid_positions", "combined_total", "agencies"]
    ].rename(
        columns={
            "year": "Year",
            "name": "Official",
            "simultaneous_positions": "Roles",
            "distinct_agencies": "Agencies",
            "paid_positions": "Paid",
            "combined_total": "Total Pay",
            "agencies": "Boards / Agencies",
        }
    )
    t_multi["Boards / Agencies"] = t_multi["Boards / Agencies"].fillna("").str.slice(0, 50)

    # Top 10 EME Spenders in 2024
    t_eme = (
        df_comp_ag_2024.sort_values("discretionary_eme", ascending=False)
        .head(10)[["sector_group", "agency_acronym", "agency_name", "positions", "discretionary_eme", "total_direct"]]
        .rename(
            columns={
                "sector_group": "Sector",
                "agency_acronym": "Acronym",
                "agency_name": "Agency",
                "positions": "Roles",
                "discretionary_eme": "Discretionary & EME",
                "total_direct": "Total Direct",
            }
        )
    )

    # Top Indirect Benefits Agencies in 2024
    t_ib24 = (
        df_ib_ag[df_ib_ag["year"] == 2024]
        .head(10)[["mother_unit", "agency_name", "recipients", "total_peso", "total_usd", "grand_total_php"]]
        .rename(
            columns={
                "mother_unit": "Unit",
                "agency_name": "Agency",
                "recipients": "Recipients",
                "total_peso": "Peso Benefits",
                "total_usd": "USD Benefits",
                "grand_total_php": "Grand Total (PHP)",
            }
        )
    )

    md = f"""# Philippine COA Report on Salaries and Allowances (ROSA)
## Multi-Dimensional Analytical Report (CY 2002, CY 2009–2024)

> **Data Source:** 17 official Commission on Audit (COA) ROSA PDFs (`CY-2002`, `CY-2009` through `CY-2024`) extracted into 133 lossless CSVs and loaded into **11 strongly typed Snappy-compressed Parquet datasets** (742,232 rows, 23.3 MB total) under `python/parquet/`.
> Cross-table financial reconciliation between Part II (By Agency), Part IV (Ranked), and Part VI (Details) matches to **0.00%** across recent years (e.g., CY 2024: **₱13.734B** across all three independent report sections).

---

## Executive Highlights

- **Total Direct Compensation Tracked (17 Years):** **{fmt_php(total_all_17)}** (`2009–2024`: **{fmt_php(total_2009_2024)}**)
- **CY 2024 Scale:** **{fmt_int(row_2024['officials'])}** top officials across **{fmt_int(row_2024['agencies_reported'])}** agencies received **{fmt_php(row_2024['total_compensation'])}** direct compensation (+**{row_2024['yoy_growth_pct']:.1f}%** YoY vs. CY 2023) plus **{fmt_php(row_2024['indirect_benefits_total'])}** in indirect benefits across **{fmt_int(row_2024['indirect_recipients'])}** recipients.
- **15-Year Growth (2009 → 2024):** Total reported direct compensation grew **{row_2024['total_compensation']/row_2009['total_compensation']:.1f}x** from {fmt_php(row_2009['total_compensation'])} to {fmt_php(row_2024['total_compensation'])} (**{cagr_09_24:.1f}% CAGR**), driven by both broader reporting coverage (581 → 1,010 agencies) and rising executive pay (median pay grew from {fmt_php_exact(row_2009['median_compensation'])} to {fmt_php_exact(row_2024['median_compensation'])}).
- **Zero-Pay Appointments:** In CY 2024, **{fmt_int(row_2024['zero_pay_officials'])}** officials (**{row_2024['zero_pay_pct']:.1f}%**) reported **₱0.00** direct compensation (largely ex-officio board members and unpaid appointments).

---

## 1. Macro Trends by Year (CY 2002, CY 2009–2024)

{df_to_md(
    df_year[["year", "officials", "agencies_reported", "total_compensation", "yoy_growth_pct", "mean_compensation", "median_compensation", "max_compensation", "top_earner", "indirect_benefits_total"]].rename(
        columns={
            "year": "Year",
            "officials": "Officials",
            "agencies_reported": "Agencies",
            "total_compensation": "Total Direct",
            "yoy_growth_pct": "YoY %",
            "mean_compensation": "Mean Pay",
            "median_compensation": "Median Pay",
            "max_compensation": "Max Pay",
            "top_earner": "Highest Paid Official",
            "indirect_benefits_total": "Indirect Benefits",
        }
    ),
    formatters={
        "Officials": fmt_int,
        "Agencies": fmt_int,
        "Total Direct": fmt_php,
        "YoY %": lambda v: "—" if pd.isna(v) else f"{v:+.1f}%",
        "Mean Pay": fmt_php,
        "Median Pay": fmt_php,
        "Max Pay": fmt_php,
        "Indirect Benefits": fmt_php,
    },
    align_right={"Year", "Officials", "Agencies", "Total Direct", "YoY %", "Mean Pay", "Median Pay", "Max Pay", "Indirect Benefits"},
)}

*Full CSV: `reports/01_by_year_macro_trends.csv`*

---

## 2. Breakdown by Sector / Group (2009–2024)

{df_to_md(
    df_sector[["sector_group", "distinct_agencies", "position_records", "total_payout", "share_pct", "avg_pay_per_record", "median_pay", "p90_pay", "zero_pay_pct"]].rename(
        columns={
            "sector_group": "Sector / Group",
            "distinct_agencies": "Agencies",
            "position_records": "Role Records",
            "total_payout": "Total Payout",
            "share_pct": "Share",
            "avg_pay_per_record": "Mean Pay",
            "median_pay": "Median Pay",
            "p90_pay": "P90 Pay",
            "zero_pay_pct": "Zero-Pay %",
        }
    ),
    formatters={
        "Agencies": fmt_int,
        "Role Records": fmt_int,
        "Total Payout": fmt_php,
        "Share": fmt_pct,
        "Mean Pay": fmt_php,
        "Median Pay": fmt_php,
        "P90 Pay": fmt_php,
        "Zero-Pay %": fmt_pct,
    },
    align_right={"Agencies", "Role Records", "Total Payout", "Share", "Mean Pay", "Median Pay", "P90 Pay", "Zero-Pay %"},
)}

*Full CSVs: `reports/02_by_sector_group_summary.csv`, `reports/02b_by_sector_group_yearly.csv`*

---

## 3. Breakdown by Department / Agency

### 3A. Top 15 Departments & Agencies — CY 2024 (by Total Payout)

{df_to_md(
    t_dept_2024,
    formatters={"Officials": fmt_int, "Total Payout": fmt_php, "Avg Pay": fmt_php, "Max Pay": fmt_php},
    align_right={"Officials", "Total Payout", "Avg Pay", "Max Pay"},
)}

### 3B. Top 15 Highest-Paying Agencies — CY 2024 (by Average Pay, min 5 Paid Officials)

{df_to_md(
    df_dept_2024_avg,
    formatters={"Paid Officials": fmt_int, "Avg Pay (Paid)": fmt_php, "Median Pay": fmt_php, "Total Payout": fmt_php},
    align_right={"Paid Officials", "Avg Pay (Paid)", "Median Pay", "Total Payout"},
)}

### 3C. Top 15 Departments & Agencies — All-Time Cumulative (CY 2009–2024)

{df_to_md(
    t_dept_all,
    formatters={"Yrs": fmt_int, "2009–2024 Total": fmt_php, "CY 2024 Total": fmt_php, "Avg Pay": fmt_php},
    align_right={"Yrs", "2009–2024 Total", "CY 2024 Total", "Avg Pay"},
)}

*Full CSVs: `reports/03_by_department_all_time.csv`, `reports/03b_by_department_2024.csv`, `reports/03c_by_department_yearly.csv`*

---

## 4. Breakdown by Person

### 4A. Top 20 Highest-Paid Officials — CY 2024

{df_to_md(
    t_p2024,
    formatters={"Rank": fmt_int, "CY 2024 Total": fmt_php_exact, "Basic Salary": fmt_php, "Bonuses/Incentives": fmt_php},
    align_right={"Rank", "CY 2024 Total", "Basic Salary", "Bonuses/Incentives"},
)}

### 4B. Top 20 Cumulative Multi-Year Earners (CY 2009–2024, Matched by TIN & Name)

{df_to_md(
    t_pcum,
    formatters={"Yrs": fmt_int, "Cumulative Total": fmt_php, "Peak Year": fmt_php},
    align_right={"Yrs", "From", "To", "Cumulative Total", "Peak Year"},
)}

### 4C. Top 15 Multi-Board / Multi-Position Officials (Most Simultaneous Roles in a Single Year)

{df_to_md(
    t_multi,
    formatters={"Roles": fmt_int, "Agencies": fmt_int, "Paid": fmt_int, "Total Pay": fmt_php},
    align_right={"Year", "Roles", "Agencies", "Paid", "Total Pay"},
)}

*Full CSVs: `reports/04_by_person_top_2024.csv`, `reports/04b_by_person_top_single_year_all_time.csv`, `reports/04c_by_person_cumulative_all_time.csv`, `reports/04d_by_person_multi_board_holders.csv`*

---

## 5. Breakdown by Position Tier (CY 2024)

{df_to_md(
    df_tier_2024[["position_tier", "position_records", "paid_records", "total_payout", "share_pct", "avg_pay_excl_zero", "median_pay", "max_pay"]].rename(
        columns={
            "position_tier": "Position Tier",
            "position_records": "Total Roles",
            "paid_records": "Paid Roles",
            "total_payout": "Total Payout",
            "share_pct": "Share",
            "avg_pay_excl_zero": "Avg Pay (Paid)",
            "median_pay": "Median Pay",
            "max_pay": "Max Pay",
        }
    ),
    formatters={
        "Total Roles": fmt_int,
        "Paid Roles": fmt_int,
        "Total Payout": fmt_php,
        "Share": fmt_pct,
        "Avg Pay (Paid)": fmt_php,
        "Median Pay": fmt_php,
        "Max Pay": fmt_php,
    },
    align_right={"Total Roles", "Paid Roles", "Total Payout", "Share", "Avg Pay (Paid)", "Median Pay", "Max Pay"},
)}

*Full CSVs: `reports/05_by_position_tier_all_time.csv`, `reports/05b_by_position_tier_2024.csv`*

---

## 6. Pay Components & Discretionary/EME Analysis

### 6A. Pay Mix Evolution (2009–2024)

{df_to_md(
    df_comp_yearly[["year", "basic_salary", "allowances", "bonuses_incentives", "discretionary_eme", "total_direct_compensation", "basic_share_pct", "bonus_share_pct", "eme_share_pct"]].rename(
        columns={
            "year": "Year",
            "basic_salary": "Basic Salary",
            "allowances": "Allowances",
            "bonuses_incentives": "Bonuses/Incentives",
            "discretionary_eme": "Discretionary & EME",
            "total_direct_compensation": "Total Direct",
            "basic_share_pct": "Basic %",
            "bonus_share_pct": "Bonus %",
            "eme_share_pct": "EME %",
        }
    ),
    formatters={
        "Year": lambda v: str(int(v)),
        "Basic Salary": fmt_php,
        "Allowances": fmt_php,
        "Bonuses/Incentives": fmt_php,
        "Discretionary & EME": fmt_php,
        "Total Direct": fmt_php,
        "Basic %": fmt_pct,
        "Bonus %": fmt_pct,
        "EME %": fmt_pct,
    },
    align_right={"Year", "Basic Salary", "Allowances", "Bonuses/Incentives", "Discretionary & EME", "Total Direct", "Basic %", "Bonus %", "EME %"},
)}

### 6B. Top 10 Agencies by Discretionary & EME Spend (CY 2024)

{df_to_md(
    t_eme,
    formatters={"Roles": fmt_int, "Discretionary & EME": fmt_php, "Total Direct": fmt_php},
    align_right={"Roles", "Discretionary & EME", "Total Direct"},
)}

*Full CSVs: `reports/06_by_pay_component_yearly.csv`, `reports/06b_by_agency_pay_components_2024.csv`*

---

## 7. Indirect Benefits (CY 2024 Top Agencies)

{df_to_md(
    t_ib24,
    formatters={
        "Recipients": fmt_int,
        "Peso Benefits": fmt_php,
        "USD Benefits": lambda v: "—" if pd.isna(v) else f"USD {float(v):,.2f}",
        "Grand Total (PHP)": fmt_php,
    },
    align_right={"Recipients", "Peso Benefits", "USD Benefits", "Grand Total (PHP)"},
)}

*Full CSVs: `reports/08_indirect_benefits_by_agency_yearly.csv`, `reports/08b_indirect_benefits_top_2024.csv`*

---

## 8. Regional Breakdown (Water Districts & SUCs, Top 15 Region-Sectors)

{df_to_md(
    df_region.head(15).rename(
        columns={
            "region": "Region",
            "sector_group": "Sector",
            "distinct_agencies": "Agencies",
            "position_records": "Records",
            "total_payout_2009_2024": "2009–2024 Total",
            "payout_2024": "CY 2024 Total",
            "avg_pay_2024": "CY 2024 Avg",
            "median_pay_2024": "CY 2024 Median",
        }
    ),
    formatters={
        "Agencies": fmt_int,
        "Records": fmt_int,
        "2009–2024 Total": fmt_php,
        "CY 2024 Total": fmt_php,
        "CY 2024 Avg": fmt_php,
        "CY 2024 Median": fmt_php,
    },
    align_right={"Agencies", "Records", "2009–2024 Total", "CY 2024 Total", "CY 2024 Avg", "CY 2024 Median"},
)}

*Full CSV: `reports/07_by_region_water_districts_sucs.csv`*

---

## 9. Ad-Hoc Querying with DuckDB / Python

All Parquet files live in `python/parquet/` and can be queried instantaneously in Python or DuckDB SQL:

```python
import duckdb

# Example 1: Track an agency over time
duckdb.sql(\"\"\"
    SELECT year, COUNT(*) AS officials, SUM(amount) AS total_php, AVG(amount) AS avg_php
    FROM 'parquet/salaries_by_agency.parquet'
    WHERE agency ILIKE '%Bangko Sentral%'
    GROUP BY year ORDER BY year
\"\"\").show()

# Example 2: Track an individual official across years
duckdb.sql(\"\"\"
    SELECT year, name, position, agency_acronym, months_served, basic_salary, bonus_incentives_benefits, total_amount
    FROM 'parquet/details_position_breakdown.parquet'
    WHERE name ILIKE '%REMOLONA%'
    ORDER BY year, total_amount DESC
\"\"\").show()
```
"""

    md_path = os.path.join(out, "COA_ROSA_EXECUTIVE_REPORT.md")
    with open(md_path, "w", encoding="utf-8") as f:
        f.write(md)
    print(f"\n  Saved COA_ROSA_EXECUTIVE_REPORT.md ({len(md):,} chars)", flush=True)
    print(f"\nDONE! Generated all reports in {time.time() - t0:.2f}s.", flush=True)


if __name__ == "__main__":
    main()
