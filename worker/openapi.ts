/**
 * OpenAPI 3.1.0 specification for https://salaries.bettergov.ph/api/v1
 */

export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: "BetterGov.ph — Philippine Government Officials' Salaries API (COA ROSA)",
    version: '1.0.0',
    description:
      'Public, read-only, CORS-open REST API over 17 years of Commission on Audit (COA) Annual Reports on Salaries and Allowances (Years 2009–2025). Indexes 42,479 government officials and 1,558 agencies. Coverage note: COA ROSA reports compensation primarily for principal officers, executives, and governing board members — not rank-and-file civil servants. All direct pay figures are exact Philippine Pesos (PHP), gross of tax.',
    license: {
      name: 'MIT',
    },
  },
  servers: [
    {
      url: 'https://salaries.bettergov.ph',
      description: 'Production (Cloudflare Workers)',
    },
  ],
  paths: {
    '/api/v1': {
      get: {
        summary: 'API discovery index',
        description: 'Returns available endpoints, OpenAPI URL, MCP endpoint, and R2 archive URL.',
        responses: { '200': { description: 'Discovery index JSON' } },
      },
    },
    '/api/v1/people': {
      get: {
        summary: 'Global People Directory (all 42,479 government officials)',
        description:
          'Search, filter, sort, and paginate across all 42,479 government officials reported in COA ROSA (2009–2025). Alias: /api/v1/officials.',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Multi-word search across name, agency, acronym, position, tier, and sector' },
          { name: 'letter', in: 'query', schema: { type: 'string', pattern: '^[A-Z]$' }, description: 'First character of official surname (A–Z)' },
          { name: 'sector', in: 'query', schema: { type: 'string', enum: ['NGAs', 'GOCCs', 'Water Districts', 'SUCs', 'Private Sector'] } },
          { name: 'tier', in: 'query', schema: { type: 'string' }, description: 'Position tier name (e.g. Board Chair / Member, GOCC CEO / President)' },
          { name: 'agency', in: 'query', schema: { type: 'string' }, description: 'Substring filter on any agency or acronym served' },
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2009, maximum: 2025 }, description: 'Restrict to officials reported in a specific year and include that year amount & rank' },
          { name: 'hide_zero', in: 'query', schema: { type: 'boolean' }, description: 'Exclude non-compensated / ₱0.00 officials' },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['total', 'avg', 'peak', 'latest', 'years', 'name'], default: 'total' } },
          { name: 'order', in: 'query', schema: { type: 'string', enum: ['desc', 'asc'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 25 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: { '200': { description: 'Paginated list of government officials' } },
      },
    },
    '/api/v1/people/{slug}': {
      get: {
        summary: 'Single government official profile + itemized pay breakdown',
        description:
          'Returns multi-year compensation history, agencies served, itemized Part VI pay components (Basic, PERA, Allowances, Bonuses, EME, Confidential & Intelligence Fund in 2010/2012, Indirect Benefits), and agency appointments for the inspected year.',
        parameters: [
          { name: 'slug', in: 'path', required: true, schema: { type: 'string' }, example: 'remolona-eli-jr-mendiola' },
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2009, maximum: 2025 }, description: 'Year to inspect itemized pay and appointments (defaults to official latest year)' },
        ],
        responses: {
          '200': { description: 'Official profile with itemized year breakdown' },
          '404': { description: 'Official not found' },
        },
      },
    },
    '/api/v1/directory': {
      get: {
        summary: 'Global Agencies & Departments Directory (all 1,558 agencies)',
        description:
          'Search, filter, sort, and paginate across all 1,558 Philippine National Government Agencies, GOCCs, Water Districts, and SUCs (2009–2025). Aliases: /api/v1/agencies, /api/v1/departments.',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Search by agency name, sector, or region' },
          { name: 'letter', in: 'query', schema: { type: 'string', pattern: '^[A-Z]$' }, description: 'First letter of agency name (A–Z)' },
          { name: 'sector', in: 'query', schema: { type: 'string', enum: ['NGAs', 'GOCCs', 'Water Districts', 'SUCs'] } },
          { name: 'region', in: 'query', schema: { type: 'string' }, description: 'Region filter (e.g. NCR, REGION IV-A, CAR)' },
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2009, maximum: 2025 }, description: 'Return agency figures for a single year instead of all-years cumulative' },
          { name: 'min_officials', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['total', 'avg', 'officials', 'max_pay', 'yoy', 'name'], default: 'total' } },
          { name: 'order', in: 'query', schema: { type: 'string', enum: ['desc', 'asc'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 25 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: { '200': { description: 'Paginated list of agencies' } },
      },
    },
    '/api/v1/directory/{slug}': {
      get: {
        summary: 'Single department / agency profile + officials roster',
        description:
          'Returns cumulative and yearly payout history plus the full reported officials roster for the requested year (defaults to latest reported year).',
        parameters: [
          { name: 'slug', in: 'path', required: true, schema: { type: 'string' }, example: 'bangko-sentral-ng-pilipinas' },
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2009, maximum: 2025 } },
          { name: 'roster_limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 } },
        ],
        responses: {
          '200': { description: 'Agency profile and roster' },
          '404': { description: 'Agency not found' },
        },
      },
    },
    '/api/v1/overview': {
      get: {
        summary: 'Macro 17-year overview (2009–2025)',
        responses: { '200': { description: 'Macro KPIs, yearly trends, sector totals, top earners, multi-board holders' } },
      },
    },
    '/api/v1/years': {
      get: {
        summary: 'List all 17 annual reports (2009–2025)',
        responses: { '200': { description: 'Annual summary records with direct R2 PDF links' } },
      },
    },
    '/api/v1/years/{year}': {
      get: {
        summary: 'Single-year annual report snapshot',
        parameters: [
          { name: 'year', in: 'path', required: true, schema: { type: 'integer', minimum: 2009, maximum: 2025 } },
          { name: 'top_limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: { '200': { description: 'Annual summary, sectors, tiers, top agencies, and top officials' } },
      },
    },
    '/api/v1/sectors': {
      get: {
        summary: 'Sector summaries & position tier benchmarks',
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2009, maximum: 2025 } },
        ],
        responses: { '200': { description: 'Sector and tier compensation statistics' } },
      },
    },
    '/api/v1/regions': {
      get: {
        summary: 'Regional breakdown (Water Districts & SUCs)',
        parameters: [
          { name: 'sector', in: 'query', schema: { type: 'string', enum: ['Water Districts', 'SUCs'] } },
        ],
        responses: { '200': { description: 'Regional totals, averages, and medians' } },
      },
    },
    '/api/v1/indirect-benefits': {
      get: {
        summary: 'Indirect benefits (Provident Fund PHP & Foreign Service USD)',
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2015, maximum: 2025 } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
        ],
        responses: { '200': { description: 'Indirect benefits by agency and top latest-year recipients' } },
      },
    },
    '/api/v1/sources': {
      get: {
        summary: 'Source PDFs (SHA-256 + R2 links), Parquet/CSV downloads, and cross-check audit',
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2009, maximum: 2025 } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['EXACT', 'EXPLAINED', 'WARN'] } },
        ],
        responses: { '200': { description: 'Provenance manifest and reconciliation ledger' } },
      },
    },
  },
};
