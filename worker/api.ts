/**
 * Public read-only REST API (v1) for Philippine Government Officials' Salaries
 * (COA Report on Salaries and Allowances, Years 2009–2024).
 *
 * Mirrors the BetterGov.ph budget.bettergov.ph API conventions:
 *   - Envelope: { meta: {...}, data: ... }
 *   - Errors:   { error: "<slug>", message } with matching HTTP status
 *   - CORS:     Access-Control-Allow-Origin: * on every response
 *   - Amounts:  Exact Philippine Pesos (₱), Gross of Tax
 *
 * The MCP server (worker/mcp.ts) delegates to these exact same functions so
 * REST API and MCP tool responses can never drift apart.
 */

import { OPENAPI_SPEC } from './openapi';

export interface AssetsFetcher {
  fetch(request: Request | string): Promise<Response>;
}

export interface Env {
  ASSETS: AssetsFetcher;
}

export const SITE_ORIGIN = 'https://salaries.bettergov.ph';
export const R2_ORIGIN = 'https://salaries-assets.bettergov.ph';
export const YEARS = [
  2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016,
  2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
] as const;

export const COVERAGE_DISCLAIMER =
  'COA Report on Salaries and Allowances (ROSA) covers primarily principal officers, executives, and governing board members — not rank-and-file government employees. All direct compensation amounts are exact Philippine Pesos (PHP), gross of tax.';

const SAFE_SLUG_RE = /^[a-z0-9-]+$/;
const SAFE_LETTER_RE = /^[A-Z]$/;
const VALID_SECTORS = new Set(['NGAs', 'GOCCs', 'Water Districts', 'SUCs', 'Private Sector', 'LGUs', 'Unknown']);

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// TODO(security): Public civic open-data API — intentionally unauthenticated and
// CORS-open (*) for read-only public COA ROSA records, matching budget.bettergov.ph.
// Edge rate limiting should be enforced via Cloudflare WAF/Rate Limiting rules.
export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
  'Access-Control-Max-Age': '86400',
};

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function ok(body: unknown, cacheSeconds = 300): Response {
  return Response.json(body, {
    headers: {
      ...CORS_HEADERS,
      'Cache-Control': `public, max-age=${cacheSeconds}, s-maxage=3600`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function apiErrorResponse(e: unknown): Response {
  const err =
    e instanceof ApiError
      ? e
      : new ApiError(500, 'query_failed', 'An unexpected error occurred while serving this request.');
  return Response.json(
    { error: err.code, message: err.message },
    {
      status: err.status,
      headers: {
        ...CORS_HEADERS,
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
}

// ---------------------------------------------------------------------------
// Edge-cached Static Asset Loaders (memory-efficient)
// ---------------------------------------------------------------------------

interface DeptRecord {
  slug: string;
  sector: string;
  region: string;
  agency: string;
  yearsReported: number;
  firstYear: number;
  lastYear: number;
  totalRecords: number;
  totalAll: number;
  avgAll: number;
  medianAll: number;
  maxPay: number;
  topEarnerAll: string;
  officialsLatest: number | null;
  payoutLatest: number | null;
  avgLatest: number | null;
  yoyPct: number | null;
  series: [number, number, number, number][];
}

// Compact raw tuple from public/data/people.json:
// [0:slug, 1:name, 2:firstYear, 3:lastYear, 4:yearsCount, 5:total,
//  6:peakAmount, 7:peakYear, 8:latestAmount, 9:sectorIdx, 10:agencyIdx,
//  11:tierIdx, 12:position, 13:agencyIds[], 14:history[[yr, amt, rank, posCount]], 15:unitIds[]]
type RawPersonRow = [
  string,
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
  number[],
  [number, number, number | null, number][],
  number[]?,
];

interface RawPeoplePayload {
  totalCount: number;
  sectors: string[];
  tiers: string[];
  agencies: string[];
  rows: RawPersonRow[];
}

interface RawYearPayload {
  year: number;
  officials: unknown[][];
  agencyRows: unknown[][];
}

interface OverviewPayload {
  years: number[];
  latestYear: number;
  byYear: Array<Record<string, unknown> & { year: number }>;
  bySector: Array<Record<string, unknown>>;
  bySectorYearly: Array<Record<string, unknown> & { year: number }>;
  byTierYearly: Array<Record<string, unknown> & { year: number }>;
  byRegion: Array<Record<string, unknown> & { region: string; sector: string }>;
  topCumulative: Array<Record<string, unknown>>;
  topMultiBoard: Array<Record<string, unknown> & { year: number }>;
  topEmeLatest: Array<Record<string, unknown>>;
  indirectByAgencyYearly: Array<Record<string, unknown> & { year: number }>;
  indirectTopLatest: Array<Record<string, unknown> & { name: string; unit: string; agency: string }>;
  privateSectorYearly: Array<Record<string, unknown>>;
}

interface SourcesPayload {
  generatedAt: string;
  gitCommit: string;
  defaultR2BaseUrl: string;
  coaPortalUrl: string;
  summary: Record<string, unknown> & { yearsCovered: number[]; missingYears: number[] };
  documents: Array<Record<string, unknown> & { year: number; r2Key: string; sizeBytes: number; pages: number; tablesExtracted: number; rawCsvRows: number; pdfSpotCheck?: { verified: boolean } }>;
  checks: Array<Record<string, unknown> & { year: number; status: string }>;
  downloads: {
    webJson: Array<Record<string, unknown>>;
    parquet: Array<Record<string, unknown> & { dataset: string; r2Key: string }>;
    reports: Array<Record<string, unknown> & { r2Key: string }>;
  };
}

let cachedOverview: OverviewPayload | null = null;
let cachedDepts: DeptRecord[] | null = null;
let cachedDeptBySlug: Map<string, DeptRecord> | null = null;
let cachedDeptByUpperName: Map<string, DeptRecord> | null = null;
let cachedPeople: RawPeoplePayload | null = null;
let cachedPeopleBySlug: Map<string, RawPersonRow> | null = null;
let cachedSources: SourcesPayload | null = null;
// Small LRU cache (max 2 years) to stay comfortably within Worker 128MB memory limit
const yearCache = new Map<number, RawYearPayload>();

async function fetchJsonAsset<T>(env: Env, origin: string, assetPath: string): Promise<T> {
  const res = await env.ASSETS.fetch(new Request(`${origin}${assetPath}`));
  if (!res.ok) {
    throw new ApiError(500, 'asset_unavailable', `Dataset asset ${assetPath} could not be loaded.`);
  }
  return (await res.json()) as T;
}

async function loadOverview(env: Env, origin: string): Promise<OverviewPayload> {
  if (cachedOverview) return cachedOverview;
  const raw = await fetchJsonAsset<OverviewPayload>(env, origin, '/data/overview.json');
  cachedOverview = {
    ...raw,
    years: raw.years.filter((y) => y >= 2009),
    byYear: raw.byYear.filter((y) => y.year >= 2009),
  };
  return cachedOverview;
}

async function loadDepartments(env: Env, origin: string): Promise<DeptRecord[]> {
  if (cachedDepts) return cachedDepts;
  const list = await fetchJsonAsset<DeptRecord[]>(env, origin, '/data/departments.json');
  cachedDepts = list;
  cachedDeptBySlug = new Map(list.map((d) => [d.slug, d]));
  cachedDeptByUpperName = new Map();
  for (const d of list) {
    const key = d.agency.toUpperCase();
    if (!cachedDeptByUpperName.has(key)) cachedDeptByUpperName.set(key, d);
  }
  return list;
}

async function loadPeople(env: Env, origin: string): Promise<RawPeoplePayload> {
  if (cachedPeople) return cachedPeople;
  const payload = await fetchJsonAsset<RawPeoplePayload>(env, origin, '/data/people.json');
  cachedPeople = payload;
  cachedPeopleBySlug = new Map(payload.rows.map((r) => [r[0], r]));
  return payload;
}

async function loadSources(env: Env, origin: string): Promise<SourcesPayload> {
  if (cachedSources) return cachedSources;
  const raw = await fetchJsonAsset<SourcesPayload>(env, origin, '/data/sources_methodology.json');
  const docs = raw.documents.filter((d) => d.year >= 2009);
  const checks = raw.checks.filter((c) => c.year >= 2009);
  const totalPdfBytes = docs.reduce((acc, d) => acc + d.sizeBytes, 0);
  cachedSources = {
    ...raw,
    documents: docs,
    checks,
    summary: {
      ...raw.summary,
      totalPdfs: docs.length,
      yearsCovered: raw.summary.yearsCovered.filter((y) => y >= 2009),
      missingYears: [],
      totalPdfPages: docs.reduce((acc, d) => acc + d.pages, 0),
      totalPdfBytes,
      totalPdfSizeLabel: `${(totalPdfBytes / (1024 * 1024)).toFixed(2)} MB`,
      totalCsvFiles: docs.reduce((acc, d) => acc + d.tablesExtracted, 0),
      totalCsvRows: docs.reduce((acc, d) => acc + d.rawCsvRows, 0),
      totalChecks: checks.length,
      checksExact: checks.filter((c) => c.status === 'EXACT').length,
      checksExplained: checks.filter((c) => c.status === 'EXPLAINED').length,
      checksWarn: checks.filter((c) => c.status === 'WARN').length,
      pdfSpotChecksPassed: docs.filter((d) => d.pdfSpotCheck?.verified).length,
    },
    downloads: {
      ...raw.downloads,
      parquet: raw.downloads.parquet.filter((p) => p.dataset !== 'cy2002_details'),
    },
  };
  return cachedSources;
}

async function loadYear(env: Env, origin: string, year: number): Promise<RawYearPayload> {
  if (!Number.isInteger(year) || year < 2009 || year > 2025) {
    throw new ApiError(400, 'invalid_year', `Year must be an integer between 2009 and 2025.`);
  }
  const existing = yearCache.get(year);
  if (existing) return existing;
  const payload = await fetchJsonAsset<RawYearPayload>(env, origin, `/data/years/${year}.json`);
  if (yearCache.size >= 2) {
    const oldestKey = yearCache.keys().next().value;
    if (oldestKey !== undefined) yearCache.delete(oldestKey);
  }
  yearCache.set(year, payload);
  return payload;
}

// ---------------------------------------------------------------------------
// Input validation helpers
// ---------------------------------------------------------------------------

function clampInt(val: unknown, def: number, min: number, max: number, name: string): number {
  if (val === undefined || val === null || val === '') return def;
  const n = Number(val);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ApiError(400, `invalid_${name}`, `${name} must be an integer between ${min} and ${max}.`);
  }
  return n;
}

function cleanQuery(val: unknown): string {
  if (val === undefined || val === null) return '';
  const s = String(val).trim();
  if (s.length > 120) {
    throw new ApiError(400, 'query_too_long', 'Search query must be 120 characters or fewer.');
  }
  return s;
}

function cleanLetter(val: unknown): string {
  if (val === undefined || val === null || val === '') return '';
  const s = String(val).trim().toUpperCase();
  if (s === 'ALL') return '';
  if (!SAFE_LETTER_RE.test(s)) {
    throw new ApiError(400, 'invalid_letter', 'letter must be a single character A–Z.');
  }
  return s;
}

function cleanYearOpt(val: unknown): number | null {
  if (val === undefined || val === null || val === '' || String(val).toUpperCase() === 'ALL') {
    return null;
  }
  const n = Number(val);
  if (!Number.isInteger(n) || n < 2009 || n > 2025) {
    throw new ApiError(400, 'invalid_year', 'year must be an integer between 2009 and 2025.');
  }
  return n;
}

function cleanSlug(val: unknown, kind: string): string {
  const s = String(val ?? '').trim().toLowerCase();
  if (!s || s.length > 120 || !SAFE_SLUG_RE.test(s)) {
    throw new ApiError(400, `invalid_${kind}_slug`, `Invalid ${kind} slug.`);
  }
  return s;
}

function slugifyName(text: string): string {
  return (
    (text || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 96)
      .replace(/-+$/, '') || 'official'
  );
}

function formatPersonSummary(row: RawPersonRow, payload: RawPeoplePayload) {
  const yearsCount = row[4];
  const total = row[5];
  const agencies = row[13].map((id) => payload.agencies[id] ?? '').filter(Boolean);
  const units = (row[15] ?? []).map((id) => payload.agencies[id] ?? '').filter(Boolean);
  return {
    slug: row[0],
    name: row[1],
    url: `${SITE_ORIGIN}/people/${row[0]}`,
    api_url: `${SITE_ORIGIN}/api/v1/people/${row[0]}`,
    sector: payload.sectors[row[9]] ?? 'Unknown',
    agency: payload.agencies[row[10]] ?? '',
    units,
    tier: payload.tiers[row[11]] ?? 'Other',
    position: row[12],
    first_year: row[2],
    last_year: row[3],
    years_reported: yearsCount,
    total_php: total,
    avg_annual_php: Number((yearsCount > 0 ? total / yearsCount : total).toFixed(2)),
    peak_amount_php: row[6],
    peak_year: row[7],
    latest_amount_php: row[8],
    agencies_served: agencies,
  };
}

// ---------------------------------------------------------------------------
// Shared Data Functions (used by BOTH REST API and MCP Server)
// ---------------------------------------------------------------------------

export interface SearchPeopleParams {
  q?: string;
  letter?: string;
  sector?: string;
  tier?: string;
  agency?: string;
  year?: number | string | null;
  hide_zero?: boolean | string;
  sort?: string;
  order?: string;
  limit?: number | string;
  offset?: number | string;
}

export async function searchPeople(env: Env, origin: string, params: SearchPeopleParams = {}) {
  const payload = await loadPeople(env, origin);
  const q = cleanQuery(params.q);
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const letter = cleanLetter(params.letter);
  const sector = cleanQuery(params.sector);
  const tier = cleanQuery(params.tier);
  const agencyFilter = cleanQuery(params.agency).toLowerCase();
  const year = cleanYearOpt(params.year);
  const hideZero = params.hide_zero === true || params.hide_zero === 'true' || params.hide_zero === '1';
  const sort = (params.sort || 'total').toLowerCase();
  const order = (params.order || (sort === 'name' ? 'asc' : 'desc')).toLowerCase();
  const limit = clampInt(params.limit, 25, 1, 200, 'limit');
  const offset = clampInt(params.offset, 0, 0, 100000, 'offset');

  if (sector && sector.toUpperCase() !== 'ALL' && !VALID_SECTORS.has(sector)) {
    throw new ApiError(400, 'invalid_sector', `Invalid sector. Valid values: ${Array.from(VALID_SECTORS).join(', ')}`);
  }
  const allowedSorts = new Set(['total', 'avg', 'peak', 'latest', 'years', 'name']);
  if (!allowedSorts.has(sort)) {
    throw new ApiError(400, 'invalid_sort', `sort must be one of: ${Array.from(allowedSorts).join(', ')}`);
  }
  if (order !== 'asc' && order !== 'desc') {
    throw new ApiError(400, 'invalid_order', 'order must be asc or desc.');
  }

  const sectorFilterIdx =
    sector && sector.toUpperCase() !== 'ALL' ? payload.sectors.indexOf(sector) : -1;
  if (sector && sector.toUpperCase() !== 'ALL' && sectorFilterIdx === -1) {
    return {
      meta: {
        total_matches: 0,
        returned: 0,
        limit,
        offset,
        has_more: false,
        years_covered: [2009, 2025],
        disclaimer: COVERAGE_DISCLAIMER,
      },
      data: [],
    };
  }

  const tierLower = tier && tier.toUpperCase() !== 'ALL' ? tier.toLowerCase() : '';

  const matched: RawPersonRow[] = [];
  for (const row of payload.rows) {
    if (letter && !row[1].toUpperCase().startsWith(letter)) continue;
    if (sectorFilterIdx !== -1 && row[9] !== sectorFilterIdx) continue;
    if (tierLower && (payload.tiers[row[11]] ?? '').toLowerCase() !== tierLower) continue;
    if (hideZero && row[5] <= 0) continue;
    if (year !== null && !row[14].some((h) => h[0] === year)) continue;

    if (agencyFilter) {
      const latestAg = (payload.agencies[row[10]] ?? '').toLowerCase();
      const anyAg =
        latestAg.includes(agencyFilter) ||
        row[13].some((id) => (payload.agencies[id] ?? '').toLowerCase().includes(agencyFilter)) ||
        (row[15] ?? []).some((id) => (payload.agencies[id] ?? '').toLowerCase().includes(agencyFilter));
      if (!anyAg) continue;
    }

    if (tokens.length > 0) {
      const unitStr = (row[15] ?? []).map((id) => payload.agencies[id] ?? '').join(' ');
      const hay = `${row[1]} ${payload.agencies[row[10]] ?? ''} ${row[12]} ${payload.tiers[row[11]] ?? ''} ${payload.sectors[row[9]] ?? ''} ${row[13].map((id) => payload.agencies[id] ?? '').join(' ')} ${unitStr}`.toLowerCase();
      let allMatch = true;
      for (const tok of tokens) {
        if (!hay.includes(tok)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;
    }

    matched.push(row);
  }

  // Note: payload.rows is already sorted by total DESC, so skip sort when sort==='total' && order==='desc'
  if (!(sort === 'total' && order === 'desc')) {
    const dir = order === 'asc' ? 1 : -1;
    matched.sort((a, b) => {
      if (sort === 'name') return a[1].localeCompare(b[1]) * dir;
      if (sort === 'years') return (a[4] - b[4]) * dir;
      if (sort === 'peak') return (a[6] - b[6]) * dir;
      if (sort === 'latest') return (a[8] - b[8]) * dir;
      if (sort === 'avg') return (a[5] / Math.max(1, a[4]) - b[5] / Math.max(1, b[4])) * dir;
      return (a[5] - b[5]) * dir;
    });
  }

  const slice = matched.slice(offset, offset + limit).map((row) => {
    const base = formatPersonSummary(row, payload);
    if (year !== null) {
      const h = row[14].find((e) => e[0] === year);
      return {
        ...base,
        year_amount_php: h ? h[1] : null,
        year_rank: h ? h[2] : null,
        year_roles: h ? h[3] : null,
      };
    }
    return base;
  });

  return {
    meta: {
      total_matches: matched.length,
      total_officials_indexed: payload.totalCount,
      returned: slice.length,
      limit,
      offset,
      has_more: offset + slice.length < matched.length,
      filters: {
        q: q || null,
        letter: letter || null,
        sector: sector || null,
        tier: tier || null,
        agency: agencyFilter || null,
        year,
        hide_zero: hideZero,
      },
      sort,
      order,
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: slice,
  };
}

export async function getPerson(
  env: Env,
  origin: string,
  slugInput: string,
  yearInput?: number | string | null
) {
  const slug = cleanSlug(slugInput, 'person');
  const [payload] = await Promise.all([loadPeople(env, origin), loadDepartments(env, origin)]);
  const row = cachedPeopleBySlug?.get(slug);
  if (!row) {
    throw new ApiError(404, 'person_not_found', `No government official found with slug "${slug}".`);
  }

  const requestedYear = cleanYearOpt(yearInput);
  const inspectYear = requestedYear ?? row[3]; // default to latest reported year
  const hasInspectYear = row[14].some((h) => h[0] === inspectYear);

  let itemized: Record<string, unknown> | null = null;
  let appointments: Array<Record<string, unknown>> = [];

  if (hasInspectYear) {
    const yd = await loadYear(env, origin, inspectYear);
    const upperName = row[1].toUpperCase();
    const off = yd.officials.find((o) => String(o[1] ?? '').toUpperCase() === upperName);
    if (off) {
      itemized = {
        year: inspectYear,
        rank: off[0] ?? null,
        mother_unit: off[2] ?? '',
        agency: off[3] ?? '',
        sector: off[4] ?? '',
        position: off[5] ?? '',
        tier: off[6] ?? '',
        roles_count: off[7] ?? 1,
        total_direct_php: off[8] ?? 0,
        basic_salary_php: off[9] ?? null,
        pera_adcom_honorarium_php: off[10] ?? null,
        allowances_php: off[11] ?? null,
        bonuses_incentives_php: off[12] ?? null,
        others_php: off[13] ?? null,
        prior_years_adjustment_php: off[14] ?? null,
        discretionary_eme_php: off[15] ?? null,
        confidential_intelligence_fund_php: off[18] ?? null,
        indirect_benefits_php: off[16] ?? null,
        indirect_benefits_usd: off[17] ?? null,
        source_pdf_url: `${R2_ORIGIN}/pdfs/CY-${inspectYear}.pdf`,
      };
    }

    appointments = yd.agencyRows
      .filter((r) => String(r[3] ?? '').toUpperCase() === upperName)
      .sort((a, b) => Number(b[6] ?? 0) - Number(a[6] ?? 0))
      .map((r) => {
        const agName = String(r[2] ?? '');
        const dept = cachedDeptByUpperName?.get(agName.toUpperCase());
        return {
          agency: agName,
          agency_slug: dept?.slug ?? null,
          agency_url: dept ? `${SITE_ORIGIN}/agencies/${dept.slug}` : null,
          sector: String(r[0] ?? ''),
          region: String(r[1] ?? ''),
          position: String(r[4] ?? ''),
          tier: String(r[5] ?? ''),
          amount_php: Number(r[6] ?? 0),
        };
      });
  }

  const summary = formatPersonSummary(row, payload);
  return {
    meta: {
      inspected_year: inspectYear,
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: {
      ...summary,
      history: row[14]
        .slice()
        .reverse()
        .map((h) => ({
          year: h[0],
          amount_php: h[1],
          rank: h[2],
          roles_count: h[3],
          source_pdf_url: `${R2_ORIGIN}/pdfs/CY-${h[0]}.pdf`,
        })),
      itemized_year: itemized,
      appointments_in_year: appointments,
    },
  };
}

export interface SearchDirectoryParams {
  q?: string;
  letter?: string;
  sector?: string;
  region?: string;
  year?: number | string | null;
  min_officials?: number | string;
  sort?: string;
  order?: string;
  limit?: number | string;
  offset?: number | string;
}

export async function searchDirectory(env: Env, origin: string, params: SearchDirectoryParams = {}) {
  const depts = await loadDepartments(env, origin);
  const q = cleanQuery(params.q);
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const letter = cleanLetter(params.letter);
  const sector = cleanQuery(params.sector);
  const region = cleanQuery(params.region).toLowerCase();
  const year = cleanYearOpt(params.year);
  const minOfficials = clampInt(params.min_officials, 1, 1, 100000, 'min_officials');
  const sort = (params.sort || 'total').toLowerCase();
  const order = (params.order || (sort === 'name' ? 'asc' : 'desc')).toLowerCase();
  const limit = clampInt(params.limit, 25, 1, 200, 'limit');
  const offset = clampInt(params.offset, 0, 0, 10000, 'offset');

  if (sector && sector.toUpperCase() !== 'ALL' && !VALID_SECTORS.has(sector)) {
    throw new ApiError(400, 'invalid_sector', `Invalid sector. Valid values: ${Array.from(VALID_SECTORS).join(', ')}`);
  }
  const allowedSorts = new Set(['total', 'avg', 'officials', 'max_pay', 'yoy', 'name']);
  if (!allowedSorts.has(sort)) {
    throw new ApiError(400, 'invalid_sort', `sort must be one of: ${Array.from(allowedSorts).join(', ')}`);
  }
  if (order !== 'asc' && order !== 'desc') {
    throw new ApiError(400, 'invalid_order', 'order must be asc or desc.');
  }

  const mapped = depts
    .map((d) => {
      if (year !== null) {
        const pt = d.series.find((s) => s[0] === year);
        if (!pt) return null;
        const prev = d.series.find((s) => s[0] === year - 1);
        const yoy = prev && prev[2] > 0 ? Number((((pt[2] - prev[2]) / prev[2]) * 100).toFixed(1)) : null;
        return {
          slug: d.slug,
          agency: d.agency,
          url: `${SITE_ORIGIN}/agencies/${d.slug}`,
          api_url: `${SITE_ORIGIN}/api/v1/directory/${d.slug}`,
          sector: d.sector,
          region: d.region || null,
          first_year: d.firstYear,
          last_year: d.lastYear,
          years_reported: d.yearsReported,
          year,
          officials: pt[1],
          total_php: pt[2],
          avg_pay_php: pt[3],
          max_pay_all_time_php: d.maxPay,
          yoy_pct: yoy,
        };
      }
      return {
        slug: d.slug,
        agency: d.agency,
        url: `${SITE_ORIGIN}/agencies/${d.slug}`,
        api_url: `${SITE_ORIGIN}/api/v1/directory/${d.slug}`,
        sector: d.sector,
        region: d.region || null,
        first_year: d.firstYear,
        last_year: d.lastYear,
        years_reported: d.yearsReported,
        officials: d.totalRecords,
        total_php: d.totalAll,
        avg_pay_php: d.avgAll,
        median_pay_php: d.medianAll,
        max_pay_all_time_php: d.maxPay,
        top_earner_all_time: d.topEarnerAll,
        payout_latest_php: d.payoutLatest,
        officials_latest: d.officialsLatest,
        yoy_pct: d.yoyPct,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .filter((r) => (!letter ? true : r.agency.trim().toUpperCase().startsWith(letter)))
    .filter((r) => (!sector || sector.toUpperCase() === 'ALL' ? true : r.sector === sector))
    .filter((r) => (!region ? true : (r.region ?? '').toLowerCase().includes(region)))
    .filter((r) => r.officials >= minOfficials)
    .filter((r) => {
      if (tokens.length === 0) return true;
      const hay = `${r.agency} ${r.sector} ${r.region ?? ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });

  const dir = order === 'asc' ? 1 : -1;
  mapped.sort((a, b) => {
    if (sort === 'name') return a.agency.localeCompare(b.agency) * dir;
    if (sort === 'avg') return (a.avg_pay_php - b.avg_pay_php) * dir;
    if (sort === 'officials') return (a.officials - b.officials) * dir;
    if (sort === 'max_pay') return (a.max_pay_all_time_php - b.max_pay_all_time_php) * dir;
    if (sort === 'yoy') return ((a.yoy_pct ?? -Infinity) - (b.yoy_pct ?? -Infinity)) * dir;
    return (a.total_php - b.total_php) * dir;
  });

  const slice = mapped.slice(offset, offset + limit);

  return {
    meta: {
      total_matches: mapped.length,
      total_agencies_indexed: depts.length,
      returned: slice.length,
      limit,
      offset,
      has_more: offset + slice.length < mapped.length,
      filters: {
        q: q || null,
        letter: letter || null,
        sector: sector || null,
        region: region || null,
        year,
        min_officials: minOfficials,
      },
      sort,
      order,
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: slice,
  };
}

export async function getAgency(
  env: Env,
  origin: string,
  slugInput: string,
  yearInput?: number | string | null,
  rosterLimitInput?: number | string
) {
  const slug = cleanSlug(slugInput, 'agency');
  await loadDepartments(env, origin);
  const dept = cachedDeptBySlug?.get(slug);
  if (!dept) {
    throw new ApiError(404, 'agency_not_found', `No department or agency found with slug "${slug}".`);
  }

  const availableYears = dept.series.map((s) => s[0]).sort((a, b) => b - a);
  const requestedYear = cleanYearOpt(yearInput);
  const rosterYear = requestedYear ?? availableYears[0] ?? dept.lastYear;
  const rosterLimit = clampInt(rosterLimitInput, 100, 1, 500, 'roster_limit');

  let roster: Array<Record<string, unknown>> = [];
  let totalRosterCount = 0;

  if (availableYears.includes(rosterYear)) {
    const yd = await loadYear(env, origin, rosterYear);
    const fullRoster = yd.agencyRows
      .filter((r) => String(r[2] ?? '') === dept.agency)
      .sort((a, b) => Number(b[6] ?? 0) - Number(a[6] ?? 0));
    totalRosterCount = fullRoster.length;
    roster = fullRoster.slice(0, rosterLimit).map((r) => {
      const name = String(r[3] ?? '');
      const personSlug = slugifyName(name);
      return {
        name,
        person_slug: personSlug,
        person_url: `${SITE_ORIGIN}/people/${personSlug}`,
        position: String(r[4] ?? ''),
        tier: String(r[5] ?? ''),
        amount_php: Number(r[6] ?? 0),
      };
    });
  }

  return {
    meta: {
      roster_year: rosterYear,
      roster_total: totalRosterCount,
      roster_returned: roster.length,
      source_pdf_url: `${R2_ORIGIN}/pdfs/CY-${rosterYear}.pdf`,
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: {
      slug: dept.slug,
      agency: dept.agency,
      url: `${SITE_ORIGIN}/agencies/${dept.slug}`,
      api_url: `${SITE_ORIGIN}/api/v1/directory/${dept.slug}`,
      sector: dept.sector,
      region: dept.region || null,
      first_year: dept.firstYear,
      last_year: dept.lastYear,
      years_reported: dept.yearsReported,
      total_role_records: dept.totalRecords,
      total_all_years_php: dept.totalAll,
      avg_all_years_php: dept.avgAll,
      median_all_years_php: dept.medianAll,
      max_individual_pay_php: dept.maxPay,
      top_earner_all_time: dept.topEarnerAll,
      payout_latest_php: dept.payoutLatest,
      officials_latest: dept.officialsLatest,
      yoy_pct: dept.yoyPct,
      yearly_series: dept.series
        .slice()
        .reverse()
        .map(([yr, officials, total, avg]) => ({
          year: yr,
          officials,
          total_php: total,
          avg_pay_php: avg,
        })),
      roster,
    },
  };
}

export async function getOverview(env: Env, origin: string) {
  const [ov, depts] = await Promise.all([loadOverview(env, origin), loadDepartments(env, origin)]);
  const totalDirect = ov.byYear.reduce((a, y) => a + Number(y.total ?? 0), 0);
  const totalOfficialYears = ov.byYear.reduce((a, y) => a + Number(y.officials ?? 0), 0);
  const totalIndirect = ov.byYear.reduce((a, y) => a + Number(y.ibTotal ?? 0), 0);
  return {
    meta: {
      years_covered: ov.years,
      latest_year: ov.latestYear,
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: {
      summary: {
        reports_count: ov.years.length,
        agencies_count: depts.length,
        total_official_year_records: totalOfficialYears,
        total_direct_compensation_php: Number(totalDirect.toFixed(2)),
        total_indirect_benefits_php: Number(totalIndirect.toFixed(2)),
      },
      by_year: ov.byYear,
      by_sector: ov.bySector,
      top_cumulative_earners: ov.topCumulative.slice(0, 25),
      top_multi_board_officials: ov.topMultiBoard.slice(0, 25),
    },
  };
}

export async function getYearsList(env: Env, origin: string) {
  const ov = await loadOverview(env, origin);
  return {
    meta: {
      count: ov.byYear.length,
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: ov.byYear
      .slice()
      .reverse()
      .map((y) => ({
        ...y,
        url: `${SITE_ORIGIN}/year/${y.year}`,
        api_url: `${SITE_ORIGIN}/api/v1/years/${y.year}`,
        source_pdf_url: `${R2_ORIGIN}/pdfs/CY-${y.year}.pdf`,
      })),
  };
}

export async function getYearSummary(env: Env, origin: string, yearInput: number | string, topLimitInput?: number | string) {
  const year = clampInt(yearInput, 2025, 2009, 2025, 'year');
  const topLimit = clampInt(topLimitInput, 20, 1, 100, 'top_limit');
  const [ov, depts, yd] = await Promise.all([
    loadOverview(env, origin),
    loadDepartments(env, origin),
    loadYear(env, origin, year),
  ]);

  const yrRow = ov.byYear.find((y) => y.year === year);
  if (!yrRow) {
    throw new ApiError(404, 'year_not_found', `No annual report found for Year ${year}.`);
  }

  const topAgencies = depts
    .map((d) => {
      const pt = d.series.find((s) => s[0] === year);
      if (!pt) return null;
      return {
        slug: d.slug,
        agency: d.agency,
        url: `${SITE_ORIGIN}/agencies/${d.slug}`,
        sector: d.sector,
        officials: pt[1],
        total_php: pt[2],
        avg_pay_php: pt[3],
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.total_php - a.total_php)
    .slice(0, topLimit);

  const topOfficials = yd.officials.slice(0, topLimit).map((o) => {
    const name = String(o[1] ?? '');
    const slug = slugifyName(name);
    return {
      rank: o[0] ?? null,
      name,
      slug,
      url: `${SITE_ORIGIN}/people/${slug}`,
      unit: String(o[2] ?? ''),
      agency: String(o[3] ?? ''),
      sector: String(o[4] ?? ''),
      position: String(o[5] ?? ''),
      tier: String(o[6] ?? ''),
      total_php: Number(o[8] ?? 0),
    };
  });

  return {
    meta: {
      year,
      url: `${SITE_ORIGIN}/year/${year}`,
      source_pdf_url: `${R2_ORIGIN}/pdfs/CY-${year}.pdf`,
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: {
      summary: yrRow,
      sectors: ov.bySectorYearly.filter((s) => s.year === year),
      position_tiers: ov.byTierYearly.filter((t) => t.year === year),
      top_agencies: topAgencies,
      top_officials: topOfficials,
    },
  };
}

export async function getSectorsAndTiers(env: Env, origin: string, yearInput?: number | string | null) {
  const ov = await loadOverview(env, origin);
  const year = cleanYearOpt(yearInput);
  return {
    meta: {
      year: year ?? 'ALL',
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: {
      sectors_all_years: ov.bySector,
      sectors_yearly: year ? ov.bySectorYearly.filter((s) => s.year === year) : ov.bySectorYearly,
      position_tiers: year ? ov.byTierYearly.filter((t) => t.year === year) : ov.byTierYearly,
    },
  };
}

export async function getRegions(env: Env, origin: string, sectorInput?: string) {
  const ov = await loadOverview(env, origin);
  const sector = cleanQuery(sectorInput);
  const rows = ov.byRegion.filter((r) =>
    !sector || sector.toUpperCase() === 'ALL' ? true : r.sector.toLowerCase() === sector.toLowerCase()
  );
  return {
    meta: {
      count: rows.length,
      sector: sector || 'ALL',
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: rows,
  };
}

export async function getIndirectBenefits(
  env: Env,
  origin: string,
  params: { year?: number | string | null; q?: string; limit?: number | string } = {}
) {
  const ov = await loadOverview(env, origin);
  const year = cleanYearOpt(params.year);
  const q = cleanQuery(params.q).toLowerCase();
  const limit = clampInt(params.limit, 50, 1, 200, 'limit');

  const agencies = ov.indirectByAgencyYearly
    .filter((r) => (year ? r.year === year : true))
    .filter((r) =>
      !q
        ? true
        : String(r.agency ?? '').toLowerCase().includes(q) ||
          String(r.unit ?? '').toLowerCase().includes(q)
    )
    .slice(0, limit);

  const topRecipientsLatest = ov.indirectTopLatest
    .filter((r) =>
      !q
        ? true
        : r.name.toLowerCase().includes(q) ||
          r.agency.toLowerCase().includes(q) ||
          r.unit.toLowerCase().includes(q)
    )
    .slice(0, limit);

  return {
    meta: {
      year: year ?? 'ALL',
      latest_year: ov.latestYear,
      agencies_returned: agencies.length,
      recipients_latest_returned: topRecipientsLatest.length,
      disclaimer: COVERAGE_DISCLAIMER,
    },
    data: {
      by_agency_yearly: agencies,
      top_recipients_latest: topRecipientsLatest,
    },
  };
}

export async function getSourcesAndAudit(
  env: Env,
  origin: string,
  params: { year?: number | string | null; status?: string } = {}
) {
  const src = await loadSources(env, origin);
  const year = cleanYearOpt(params.year);
  const status = cleanQuery(params.status).toUpperCase();
  if (status && status !== 'ALL' && !['EXACT', 'EXPLAINED', 'WARN'].includes(status)) {
    throw new ApiError(400, 'invalid_status', 'status must be EXACT, EXPLAINED, or WARN.');
  }

  const base = src.defaultR2BaseUrl.replace(/\/+$/, '');
  const documents = src.documents
    .filter((d) => (year ? d.year === year : true))
    .map((d) => ({
      ...d,
      r2_url: `${base}/${d.r2Key.replace(/^\/+/, '')}`,
    }));

  const checks = src.checks
    .filter((c) => (year ? c.year === year : true))
    .filter((c) => (!status || status === 'ALL' ? true : c.status === status));

  return {
    meta: {
      generated_at: src.generatedAt,
      r2_base_url: base,
      documents_count: documents.length,
      checks_count: checks.length,
    },
    data: {
      summary: src.summary,
      documents,
      downloads: {
        parquet: src.downloads.parquet.map((p) => ({
          ...p,
          r2_url: `${base}/${p.r2Key.replace(/^\/+/, '')}`,
        })),
        reports: src.downloads.reports.map((r) => ({
          ...r,
          r2_url: `${base}/${r.r2Key.replace(/^\/+/, '')}`,
        })),
      },
      checks,
    },
  };
}

// ---------------------------------------------------------------------------
// REST HTTP Router (/api/v1/*)
// ---------------------------------------------------------------------------

function apiIndex(origin: string) {
  return {
    name: "Philippine Government Officials' Salaries API (COA ROSA)",
    version: '1.0.0',
    description:
      'Public read-only API over 17 years of Commission on Audit (COA) Reports on Salaries and Allowances (Years 2009–2025), indexing 42,479 senior government officials and 1,558 agencies. All amounts are exact Philippine Pesos (PHP), gross of tax.',
    disclaimer: COVERAGE_DISCLAIMER,
    documentation: `${origin}/docs`,
    openapi: `${origin}/api/v1/openapi.json`,
    mcp: `${origin}/mcp`,
    r2_archive: R2_ORIGIN,
    endpoints: {
      people: [
        'GET /api/v1/people?q=&letter=&sector=&tier=&agency=&year=&hide_zero=&sort=&order=&limit=&offset=',
        'GET /api/v1/people/{slug}?year=',
      ],
      directory: [
        'GET /api/v1/directory?q=&letter=&sector=&region=&year=&min_officials=&sort=&order=&limit=&offset=',
        'GET /api/v1/directory/{slug}?year=&roster_limit=',
      ],
      analytics: [
        'GET /api/v1/overview',
        'GET /api/v1/years',
        'GET /api/v1/years/{year}?top_limit=',
        'GET /api/v1/sectors?year=',
        'GET /api/v1/regions?sector=',
        'GET /api/v1/indirect-benefits?year=&q=&limit=',
      ],
      provenance: [
        'GET /api/v1/sources?year=&status=',
        'GET /api/v1/openapi.json',
      ],
    },
  };
}

export async function handlePublicApi(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return Response.json(
      { error: 'method_not_allowed', message: 'This API is read-only. Use GET.' },
      { status: 405, headers: { ...CORS_HEADERS, Allow: 'GET, HEAD, OPTIONS' } }
    );
  }

  const url = new URL(request.url);
  const origin = url.origin;
  const sp = url.searchParams;
  const sub = url.pathname.replace(/^\/api\/v1\/?/, '').replace(/\/+$/, '');
  const parts = sub ? sub.split('/') : [];

  try {
    if (parts.length === 0) {
      return ok(apiIndex(origin), 600);
    }

    const head = parts[0].toLowerCase();

    if (head === 'openapi.json' && parts.length === 1) {
      return ok(OPENAPI_SPEC, 3600);
    }

    if (head === 'people' || head === 'officials') {
      if (parts.length === 1) {
        return ok(
          await searchPeople(env, origin, {
            q: sp.get('q') ?? undefined,
            letter: sp.get('letter') ?? undefined,
            sector: sp.get('sector') ?? undefined,
            tier: sp.get('tier') ?? undefined,
            agency: sp.get('agency') ?? undefined,
            year: sp.get('year') ?? undefined,
            hide_zero: sp.get('hide_zero') ?? undefined,
            sort: sp.get('sort') ?? undefined,
            order: sp.get('order') ?? undefined,
            limit: sp.get('limit') ?? undefined,
            offset: sp.get('offset') ?? undefined,
          })
        );
      }
      if (parts.length === 2) {
        return ok(await getPerson(env, origin, parts[1], sp.get('year')));
      }
    }

    if (head === 'directory' || head === 'agencies' || head === 'departments') {
      if (parts.length === 1) {
        return ok(
          await searchDirectory(env, origin, {
            q: sp.get('q') ?? undefined,
            letter: sp.get('letter') ?? undefined,
            sector: sp.get('sector') ?? undefined,
            region: sp.get('region') ?? undefined,
            year: sp.get('year') ?? undefined,
            min_officials: sp.get('min_officials') ?? undefined,
            sort: sp.get('sort') ?? undefined,
            order: sp.get('order') ?? undefined,
            limit: sp.get('limit') ?? undefined,
            offset: sp.get('offset') ?? undefined,
          })
        );
      }
      if (parts.length === 2) {
        return ok(
          await getAgency(env, origin, parts[1], sp.get('year'), sp.get('roster_limit') ?? undefined)
        );
      }
    }

    if (head === 'overview' && parts.length === 1) {
      return ok(await getOverview(env, origin), 600);
    }

    if (head === 'years') {
      if (parts.length === 1) {
        return ok(await getYearsList(env, origin), 600);
      }
      if (parts.length === 2) {
        return ok(await getYearSummary(env, origin, parts[1], sp.get('top_limit') ?? undefined), 600);
      }
    }

    if (head === 'sectors' && parts.length === 1) {
      return ok(await getSectorsAndTiers(env, origin, sp.get('year')), 600);
    }

    if (head === 'regions' && parts.length === 1) {
      return ok(await getRegions(env, origin, sp.get('sector') ?? undefined), 600);
    }

    if (head === 'indirect-benefits' && parts.length === 1) {
      return ok(
        await getIndirectBenefits(env, origin, {
          year: sp.get('year'),
          q: sp.get('q') ?? undefined,
          limit: sp.get('limit') ?? undefined,
        }),
        600
      );
    }

    if (head === 'sources' && parts.length === 1) {
      return ok(
        await getSourcesAndAudit(env, origin, {
          year: sp.get('year'),
          status: sp.get('status') ?? undefined,
        }),
        600
      );
    }

    throw new ApiError(404, 'not_found', `Unknown endpoint: /api/v1/${sub}. See /api/v1 for available endpoints.`);
  } catch (e) {
    return apiErrorResponse(e);
  }
}
