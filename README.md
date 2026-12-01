# BetterGov.ph — Philippine Government Officials' Salaries (COA ROSA Explorer)

Open-source civic data explorer, public REST API, and stateless MCP server over 17 years of Commission on Audit (COA) Annual Reports on Salaries and Allowances (ROSA), covering **Years 2009–2025**.

- **Live Portal:** https://salaries.bettergov.ph
- **API & MCP Docs:** https://salaries.bettergov.ph/docs
- **Public REST API:** https://salaries.bettergov.ph/api/v1
- **OpenAPI 3.1 Spec:** https://salaries.bettergov.ph/api/v1/openapi.json
- **MCP Endpoint (Streamable HTTP):** `https://salaries.bettergov.ph/mcp`
- **Normalized Parquet Dataset (HuggingFace):** https://huggingface.co/datasets/bettergovph/coa-salaries
- **Open Data Archive (Cloudflare R2):** https://salaries-assets.bettergov.ph

> **Coverage Note — Mostly Senior Officials & Board Members:**
> COA's Report on Salaries and Allowances (ROSA) reports gross-of-tax compensation primarily for **principal officers, department & agency executives, and governing board members** across National Government Agencies (NGAs), GOCCs, Water Districts, and State Universities & Colleges (SUCs). It does **not** include rank-and-file civil servants. Inclusion of any official or agency does not imply irregularity.

---

## Highlights

- **Global People Directory (`/people`):** Search, filter, and browse all **42,479 unique government officials** (2009–2025) by name, agency, acronym (`BSP`, `DFA`, `DOH`, `SC`, etc.), position, tier, sector, initial letter (`A–Z`), or year, with dedicated profile pages (`/people/:slug`) showing multi-year history and Part VI itemized pay breakdowns.
- **Global Agency Directory (`/agencies`):** Browse all **1,558 departments and agencies** with A–Z filtering, sector filters, and dedicated SEO-friendly agency pages (`/agencies/:slug`) featuring multi-year payout charts and full yearly officials rosters.
- **Annual Views & Analytics:** Year-by-year breakdowns (`/year/2025`–`/year/2009`), Sectors & Position Tiers (`/sectors`), Pay Mix & Indirect Benefits in PHP & USD (`/pay-mix`), and Regional Water Districts & SUCs (`/regions`).
- **Verifiable Data Provenance (`/sources`, `/methodology`):** SHA-256 fingerprints for all official COA PDFs, direct Cloudflare R2 links, Apache Parquet tables, CSV reports, and automated cross-check reconciliation logs.
- **Public REST API & MCP Server (`/api/v1`, `/mcp`):** Read-only, CORS-open JSON API and stateless Streamable HTTP MCP server sharing one unified Cloudflare Worker data engine (`worker/api.ts`).

---

## Connect via MCP (AI Agents)

### Claude Code / CLI
```bash
claude mcp add --transport http ph-salaries https://salaries.bettergov.ph/mcp
```

### Claude Desktop / Cursor / MCP Client Config
```json
{
  "mcpServers": {
    "ph-salaries": {
      "url": "https://salaries.bettergov.ph/mcp"
    }
  }
}
```

Available MCP tools: `search_people`, `get_person`, `search_directory`, `get_agency`, `get_overview`, `get_year_summary`, `get_sectors_and_tiers`, `get_regions`, `get_indirect_benefits`, `get_sources_and_audit`.

---

## Public REST API Examples

```bash
# Search government officials at BSP in Year 2025
curl -s "https://salaries.bettergov.ph/api/v1/people?agency=BSP&year=2025&limit=5" | jq

# Fetch a single official's multi-year history & itemized Year 2025 breakdown
curl -s "https://salaries.bettergov.ph/api/v1/people/remolona-eli-jr-mendiola?year=2025" | jq

# Search the global agency directory by sector and starting letter
curl -s "https://salaries.bettergov.ph/api/v1/directory?sector=GOCCs&letter=B&limit=10" | jq

# Fetch Bangko Sentral ng Pilipinas history & Year 2025 officials roster
curl -s "https://salaries.bettergov.ph/api/v1/directory/bangko-sentral-ng-pilipinas?year=2025" | jq
```

---

## Query Parquet Directly with DuckDB (Cloudflare R2)

The 11 Snappy-compressed Parquet tables and official COA PDFs are publicly hosted on Cloudflare R2 with CORS and HTTP `Range` support:

```sql
INSTALL httpfs;
LOAD httpfs;

SELECT year, COUNT(*) AS officials, ROUND(SUM(amount) / 1e9, 2) AS total_php_billions
FROM read_parquet('https://salaries-assets.bettergov.ph/parquet/officials_ranked.parquet')
WHERE year >= 2009
GROUP BY year
ORDER BY year DESC;
```

---

## Local Development

Pre-built web JSON bundles live under `public/data/`, so you can run the frontend immediately after cloning without needing the raw PDFs or Cloudflare credentials.

### Prerequisites
- Node.js 20+ and `pnpm`
- (Optional) Python 3.12+ to re-run the PDF extraction & Parquet pipeline

### Run the Web Explorer
```bash
git clone git@github.com:bettergovph/salaries.git
cd salaries
pnpm install --frozen-lockfile
pnpm dev
```

### Production Build & Cloudflare Workers Deployment
```bash
VITE_R2_BASE_URL="https://salaries-assets.bettergov.ph" pnpm run build
npx wrangler deploy
```

To test the Cloudflare Worker locally (including `/api/v1/*`, `/mcp`, `/docs`, and server-side SEO tags):
```bash
pnpm run build
npx wrangler dev
```

---

## Reproducing the Python Data Pipeline

Raw COA PDFs (`CY-2009.pdf`–`CY-2025.pdf`), intermediate CSVs, Parquet tables, and analytical reports are excluded from Git and hosted on R2 (`https://salaries-assets.bettergov.ph/`).

```bash
python3 -m venv python/venv
python/venv/bin/pip install -r python/requirements.txt

# Place COA ROSA PDFs in python/inputs/ (or download from https://salaries-assets.bettergov.ph/pdfs/)
cd python
./venv/bin/python extract_tables.py        # Step 1: PDF -> lossless CSVs (uses type3_decoder.py for 2020–2021)
./venv/bin/python build_parquet.py         # Step 2: CSVs -> normalized Snappy Parquet tables
./venv/bin/python generate_reports.py      # Step 3: Parquet -> DuckDB CSV & Markdown reports
./venv/bin/python export_web_data.py       # Step 4: Parquet -> public/data/*.json
./venv/bin/python build_sources_audit.py   # Step 5: PDF + CSV + Parquet + JSON cross-check audit
python3 build_directory_assets.py          # Step 6: Build people.json, agency slugs, sitemap.xml & robots.txt
```

---

## Architecture

```text
├── index.html                        # App shell + base SEO / OpenGraph metadata
├── public/
│   ├── og-image.png                  # 1200x630 editorial OpenGraph card
│   ├── robots.txt & sitemap.xml      # 1,583 indexable URLs (agencies, years, views)
│   ├── logos/                        # BetterGov.ph brand assets
│   └── data/                         # Pre-aggregated JSON bundles (overview, departments, people, years)
├── src/                              # React 19 + TypeScript + Vite 7 + Recharts SPA
│   ├── App.tsx                       # History API router, masthead, nav + About menu, mobile drawer
│   ├── hooks/useRosaData.ts          # Base JSON loader + lazy per-year & people directory cache
│   ├── utils/                        # Formatters, R2 URL builder, router + dynamic SEO head updater
│   └── components/                   # Overview, YearView, Directory, DepartmentPage, People, OfficialPage, etc.
├── worker/                           # Cloudflare Worker (single-Worker deployment)
│   ├── index.ts                      # Entrypoint: /api/v1, /mcp, /docs + HTMLRewriter SEO & security headers
│   ├── api.ts                        # Shared read-only data engine & REST API router
│   ├── mcp.ts                        # Stateless Streamable HTTP MCP server (10 tools)
│   ├── openapi.ts                    # OpenAPI 3.1.0 specification
│   └── docs.ts                       # Human-readable /docs reference page
├── python/                           # Lossless PDF -> CSV -> Parquet -> JSON pipeline & audit scripts
├── scripts/upload_to_r2.sh           # Cloudflare R2 asset uploader
└── wrangler.jsonc                    # Cloudflare Workers Static Assets + custom domain config
```

---

## Contributing

Contributions, bug reports, data verification notes, and UI/API improvements are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

Code in this repository is licensed under the [MIT License](LICENSE). Underlying salary and allowance figures are public records published by the Commission on Audit (COA) of the Philippines.
