/**
 * Human-readable REST API & MCP Documentation page at /docs.
 * Strictly static HTML template (no untrusted input interpolation).
 */

const DOCS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>API &amp; MCP Documentation — COA Salaries &amp; Allowances | BetterGov.ph</title>
  <meta name="description" content="Public REST API (/api/v1) and stateless Streamable HTTP MCP server (/mcp) for Philippine government officials' salaries (COA ROSA 2009–2024) on BetterGov.ph." />
  <link rel="canonical" href="https://salaries.bettergov.ph/docs" />
  <link rel="icon" type="image/svg+xml" href="/logos/bettergov-emblem.svg" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Figtree:wght@600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    :root {
      --navy: #0b4fd9; --navy-2: #0a44bd; --ink-navy: #08286e; --tint: #e8efff;
      --paper: #ffffff; --paper-2: #f4f7fc; --rule: #dbe3ef; --rule-strong: #9fb2cc;
      --ink: #0c1b33; --ink-2: #2b3a55; --ink-3: #4b5b76;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Inter', sans-serif; color: var(--ink); background: var(--paper); line-height: 1.6; }
    a { color: var(--navy); text-decoration: none; }
    a:hover { text-decoration: underline; }
    header { background: var(--paper); border-bottom: 2px solid var(--ink-navy); }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 0 24px; }
    .hdr-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 0; flex-wrap: wrap; }
    .hdr-inner img { height: 36px; display: block; }
    .hdr-links { display: flex; gap: 18px; font-size: 13.5px; font-weight: 600; }
    .hero { background: var(--navy-2); color: #fff; padding: 42px 0 38px; border-bottom: 1px solid var(--ink-navy); }
    .eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; opacity: 0.82; }
    h1 { font-family: 'Figtree', sans-serif; font-size: clamp(26px, 3.6vw, 40px); margin: 10px 0 10px; line-height: 1.1; }
    .lede { max-width: 760px; font-size: 15.5px; opacity: 0.9; margin: 0; }
    main { padding: 34px 0 64px; }
    .callout { background: var(--paper-2); border: 1px solid var(--rule-strong); border-left: 4px solid var(--navy); padding: 14px 18px; margin-bottom: 30px; font-size: 13.5px; color: var(--ink-2); }
    h2 { font-family: 'Figtree', sans-serif; font-size: 24px; margin: 36px 0 10px; padding-bottom: 8px; border-bottom: 1px solid var(--rule); }
    h3 { font-family: 'Figtree', sans-serif; font-size: 17px; margin: 22px 0 8px; }
    code { font-family: 'JetBrains Mono', monospace; font-size: 12.5px; background: var(--paper-2); border: 1px solid var(--rule); padding: 1px 5px; color: var(--ink-navy); }
    pre { margin: 10px 0 18px; padding: 14px 16px; background: #0c1b33; color: #f4f7fc; font-family: 'JetBrains Mono', monospace; font-size: 12.5px; overflow-x: auto; line-height: 1.55; }
    table { width: 100%; border-collapse: collapse; margin: 14px 0 24px; font-size: 13.5px; }
    th { text-align: left; padding: 10px 12px; font-family: 'JetBrains Mono', monospace; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.12em; background: var(--paper-2); border-bottom: 1px solid var(--rule-strong); }
    td { padding: 10px 12px; border-bottom: 1px solid var(--rule); vertical-align: top; color: var(--ink-2); }
    .method { display: inline-block; font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; padding: 2px 6px; background: var(--tint); color: var(--ink-navy); border: 1px solid #9bb8f5; }
    .cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin: 18px 0 28px; }
    .card { border: 1px solid var(--rule-strong); padding: 16px 18px; background: var(--paper); }
    .card strong { display: block; font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: var(--navy); margin-bottom: 6px; }
    @media (max-width: 720px) {
      .cards { grid-template-columns: 1fr; }
      table, thead, tbody, tr, th, td { display: block; }
      thead { display: none; }
      tr { border-bottom: 2px solid var(--rule-strong); padding: 8px 0; }
      td { border: none; padding: 4px 0; }
    }
  </style>
</head>
<body>
  <header>
    <div class="wrap hdr-inner">
      <a href="/"><img src="/logos/bettergov-primary.png" alt="BetterGov.PH" /></a>
      <nav class="hdr-links">
        <a href="/">Explorer</a>
        <a href="/agencies">Directory</a>
        <a href="/people">People</a>
        <a href="/api/v1/openapi.json">OpenAPI JSON</a>
        <a href="/sources">Sources &amp; R2</a>
      </nav>
    </div>
  </header>

  <section class="hero">
    <div class="wrap">
      <div class="eyebrow">BETTERGOV.PH · PUBLIC REST API &amp; MCP SERVER</div>
      <h1>COA Salaries &amp; Allowances API &amp; MCP</h1>
      <p class="lede">
        Read-only, CORS-open REST API (<code>/api/v1</code>) and stateless Streamable HTTP MCP server (<code>/mcp</code>) over 16 years of audited Commission on Audit (COA) Reports on Salaries and Allowances (Years 2009–2024).
      </p>
    </div>
  </section>

  <main class="wrap">
    <div class="callout">
      <strong>Coverage Note — Mostly Senior Officials &amp; Board Members:</strong>
      COA ROSA reports compensation primarily for <strong>principal officers, executives, and governing board members</strong> — not rank-and-file civil servants. All direct pay amounts are exact Philippine Pesos (PHP), gross of tax.
    </div>

    <div class="cards">
      <div class="card">
        <strong>REST API Base</strong>
        <a href="/api/v1"><code>https://salaries.bettergov.ph/api/v1</code></a>
      </div>
      <div class="card">
        <strong>MCP Endpoint (Streamable HTTP)</strong>
        <code>https://salaries.bettergov.ph/mcp</code>
      </div>
      <div class="card">
        <strong>OpenAPI 3.1 Spec</strong>
        <a href="/api/v1/openapi.json"><code>/api/v1/openapi.json</code></a>
      </div>
    </div>

    <h2 id="mcp">1. Connect with MCP (AI Agents)</h2>
    <p>Stateless Streamable HTTP transport (JSON-RPC 2.0 over <code>POST /mcp</code>). No API key required.</p>

    <h3>Claude Code / CLI</h3>
    <pre>claude mcp add --transport http ph-salaries https://salaries.bettergov.ph/mcp</pre>

    <h3>Claude Desktop / Cursor / MCP Client JSON</h3>
    <pre>{
  "mcpServers": {
    "ph-salaries": {
      "url": "https://salaries.bettergov.ph/mcp"
    }
  }
}</pre>

    <h3>Available MCP Tools (10)</h3>
    <table>
      <thead>
        <tr><th>Tool</th><th>Purpose</th></tr>
      </thead>
      <tbody>
        <tr><td><code>search_people</code></td><td>Global search across all 40,836 government officials (name, agency, acronym, position, tier, sector, letter, year).</td></tr>
        <tr><td><code>get_person</code></td><td>Full multi-year history, Part VI itemized pay breakdown (Basic, PERA, Allowances, Bonuses, EME, CIF in 2010/2012, Indirect Benefits), and agency appointments.</td></tr>
        <tr><td><code>search_directory</code></td><td>Global search across all 1,549 NGAs, GOCCs, Water Districts, and SUCs (name, letter, sector, region, year).</td></tr>
        <tr><td><code>get_agency</code></td><td>Full agency payout trend (2009–2024) plus reported officials roster for a selected year.</td></tr>
        <tr><td><code>get_overview</code></td><td>Macro 16-year totals, yearly trends, sector distribution, top cumulative earners, and multi-board leaders.</td></tr>
        <tr><td><code>get_year_summary</code></td><td>Single-year annual report snapshot (KPIs, pay mix, sectors, tiers, top agencies, top officials, R2 PDF link).</td></tr>
        <tr><td><code>get_sectors_and_tiers</code></td><td>Sector and position-tier compensation benchmarks (all years or single year).</td></tr>
        <tr><td><code>get_regions</code></td><td>Regional totals, Year 2024 averages, and medians for Water Districts and SUCs.</td></tr>
        <tr><td><code>get_indirect_benefits</code></td><td>Part V Indirect Benefits (Provident Fund PHP &amp; Foreign Service Allowances USD) by agency and top Year 2024 recipients.</td></tr>
        <tr><td><code>get_sources_and_audit</code></td><td>Official COA PDFs with SHA-256 checksums, R2 Parquet/CSV download links, and automated cross-check ledger.</td></tr>
      </tbody>
    </table>

    <h2 id="api">2. REST API Endpoints (<code>/api/v1</code>)</h2>
    <table>
      <thead>
        <tr><th>Endpoint</th><th>Description</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/people?limit=10"><code>/api/v1/people</code></a></td>
          <td>Global People Directory (40,836 officials). Params: <code>q</code>, <code>letter</code>, <code>sector</code>, <code>tier</code>, <code>agency</code>, <code>year</code>, <code>hide_zero</code>, <code>sort</code>, <code>order</code>, <code>limit</code>, <code>offset</code>. Alias: <code>/api/v1/officials</code>.</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <code>/api/v1/people/{slug}</code></td>
          <td>Single official profile, multi-year history, itemized Part VI pay breakdown, and appointments. Optional: <code>?year=2024</code>.</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/directory?limit=10"><code>/api/v1/directory</code></a></td>
          <td>Global Agency Directory (1,549 agencies). Params: <code>q</code>, <code>letter</code>, <code>sector</code>, <code>region</code>, <code>year</code>, <code>min_officials</code>, <code>sort</code>, <code>order</code>, <code>limit</code>, <code>offset</code>. Aliases: <code>/api/v1/agencies</code>, <code>/api/v1/departments</code>.</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/directory/bangko-sentral-ng-pilipinas"><code>/api/v1/directory/{slug}</code></a></td>
          <td>Single agency profile, multi-year trend, and full officials roster. Optional: <code>?year=2024&amp;roster_limit=100</code>.</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/overview"><code>/api/v1/overview</code></a></td>
          <td>Macro 16-year KPIs, yearly series (2009–2024), sector shares, top earners, and multi-board leaders.</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/years"><code>/api/v1/years</code></a> &amp; <a href="/api/v1/years/2024"><code>/api/v1/years/{year}</code></a></td>
          <td>Annual report summaries and single-year snapshots with direct R2 PDF links.</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/sectors"><code>/api/v1/sectors</code></a></td>
          <td>Sector comparisons and position tier benchmarks (optional <code>?year=2024</code>).</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/regions"><code>/api/v1/regions</code></a></td>
          <td>Regional breakdown for Water Districts and SUCs (optional <code>?sector=SUCs</code>).</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/indirect-benefits?year=2024"><code>/api/v1/indirect-benefits</code></a></td>
          <td>Provident Fund (PHP) and Foreign Service Allowances (USD) by agency and top Year 2024 recipients.</td>
        </tr>
        <tr>
          <td><span class="method">GET</span> <a href="/api/v1/sources"><code>/api/v1/sources</code></a></td>
          <td>16 official COA PDFs (SHA-256 + R2 URLs), Parquet &amp; CSV catalog, and reconciliation cross-checks.</td>
        </tr>
      </tbody>
    </table>

    <h2>3. Quick Examples</h2>
    <pre># Search government officials in BSP for Year 2024
curl -s "https://salaries.bettergov.ph/api/v1/people?agency=BSP&amp;year=2024&amp;limit=5" | jq

# Search the global agency directory by sector &amp; first letter
curl -s "https://salaries.bettergov.ph/api/v1/directory?sector=GOCCs&amp;letter=B&amp;limit=10" | jq

# Fetch Bangko Sentral ng Pilipinas profile + Year 2024 officials roster
curl -s "https://salaries.bettergov.ph/api/v1/directory/bangko-sentral-ng-pilipinas?year=2024" | jq

# Test MCP tools/list via curl
curl -s -X POST https://salaries.bettergov.ph/mcp \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq</pre>
  </main>
</body>
</html>`;

export function handleDocs(request: Request): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { Allow: 'GET, HEAD' },
    });
  }
  return new Response(DOCS_HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      // TODO(security): /docs uses an embedded <style> block; script-src remains strictly 'none'.
      'Content-Security-Policy':
        "default-src 'self'; script-src 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self';",
    },
  });
}
