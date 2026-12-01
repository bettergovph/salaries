/**
 * Stateless Streamable HTTP MCP (Model Context Protocol) server at /mcp.
 *
 * Mirrors budget.bettergov.ph/mcp:
 *   - Every JSON-RPC 2.0 message arrives via POST and returns application/json.
 *   - GET/DELETE return 405 Method Not Allowed per Streamable HTTP stateless spec.
 *   - Every tool delegates to worker/api.ts so REST and MCP outputs never drift.
 *
 * Connect:
 *   claude mcp add --transport http ph-salaries https://salaries.bettergov.ph/mcp
 */

import {
  ApiError,
  CORS_HEADERS,
  COVERAGE_DISCLAIMER,
  getAgency,
  getIndirectBenefits,
  getOverview,
  getPerson,
  getRegions,
  getSectorsAndTiers,
  getSourcesAndAudit,
  getYearSummary,
  preflight,
  searchDirectory,
  searchPeople,
  type Env,
} from './api';

const SERVER_INFO = {
  name: 'ph-salaries-data',
  title: "Philippine Government Officials' Salaries (COA ROSA)",
  version: '1.0.0',
};

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const LATEST_PROTOCOL = PROTOCOL_VERSIONS[0];

const INSTRUCTIONS = `Read-only Philippine Government Officials' Salaries dataset from the Commission on Audit (COA) Annual Report on Salaries and Allowances (ROSA), Years 2009–2025, published by BetterGov.ph (https://salaries.bettergov.ph).

CRITICAL COVERAGE NOTICE:
${COVERAGE_DISCLAIMER}

Datasets & tools:
- Global People Directory (42,479 unique officials across 2009–2025): use search_people to find any official by name, agency, acronym, position, tier, sector, or year, then call get_person with their slug for full multi-year history, Part VI itemized pay breakdown (Basic, PERA, Allowances, Bonuses, EME, Confidential & Intelligence Fund in 2010/2012, Indirect Benefits), and agency appointments.
- Global Agency Directory (1,558 NGAs, GOCCs, Water Districts, SUCs): use search_directory to find agencies by name, first letter, sector, region, or year, then call get_agency with its slug for yearly trends and the officials roster for any reported year.
- Macro & Analytics: get_overview, get_year_summary, get_sectors_and_tiers, get_regions, get_indirect_benefits, and get_sources_and_audit (with SHA-256 checksums and direct Cloudflare R2 PDF/Parquet URLs at https://salaries-assets.bettergov.ph).

Citation rules:
- Always note that COA ROSA reports gross-of-tax compensation primarily for senior officials and governing board members (excluding rank-and-file civil servants).
- Cite the official page URL (url) and source PDF URL (source_pdf_url) returned in tool results.`;

interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const TOOLS: ToolDef[] = [
  {
    name: 'search_people',
    title: 'Search Government Officials (Global People Directory)',
    description:
      'Search, filter, and sort across all 42,479 Philippine government officials reported in COA ROSA (2009–2025) by name, agency, acronym (e.g. BSP, DFA, DOH), position, tier, sector, initial letter, or year. Returns slugs to pass to get_person.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Search words matched against name, agency, acronym, position, tier, and sector' },
        letter: { type: 'string', description: 'Optional first letter of official surname (A–Z)' },
        sector: { type: 'string', enum: ['NGAs', 'GOCCs', 'Water Districts', 'SUCs', 'Private Sector'], description: 'Filter by government sector' },
        tier: { type: 'string', description: 'Filter by position tier (e.g. GOCC CEO / President, Board Chair / Member)' },
        agency: { type: 'string', description: 'Substring match on any agency served across career' },
        year: { type: 'integer', minimum: 2009, maximum: 2025, description: 'Restrict to officials reported in this year and include that year amount & rank' },
        hide_zero: { type: 'boolean', description: 'Exclude non-compensated / ₱0.00 ex-officio officials' },
        sort: { type: 'string', enum: ['total', 'avg', 'peak', 'latest', 'years', 'name'], default: 'total' },
        order: { type: 'string', enum: ['desc', 'asc'] },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 25 },
        offset: { type: 'integer', minimum: 0, default: 0 },
      },
    },
  },
  {
    name: 'get_person',
    title: 'Get Government Official Profile & Itemized Pay',
    description:
      'Get full multi-year compensation history, agencies served, Part VI itemized pay breakdown (Basic Salary, PERA, Allowances, Bonuses, EME, Confidential & Intelligence Fund in 2010/2012, Indirect Benefits PHP/USD), and agency appointments for one official.',
    inputSchema: {
      type: 'object',
      required: ['slug'],
      properties: {
        slug: { type: 'string', description: 'Official slug from search_people (e.g. remolona-eli-jr-mendiola)' },
        year: { type: 'integer', minimum: 2009, maximum: 2025, description: 'Year to inspect itemized pay and appointments (defaults to latest reported year)' },
      },
    },
  },
  {
    name: 'search_directory',
    title: 'Search Departments & Agencies (Global Directory)',
    description:
      'Search, filter, and sort all 1,558 Philippine government departments, agencies, GOCCs, Water Districts, and SUCs (2009–2025). Returns agency slugs to pass to get_agency.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Search agency name, sector, or region' },
        letter: { type: 'string', description: 'Optional first letter of agency name (A–Z)' },
        sector: { type: 'string', enum: ['NGAs', 'GOCCs', 'Water Districts', 'SUCs'] },
        region: { type: 'string', description: 'Region substring (e.g. NCR, REGION IV-A, CAR)' },
        year: { type: 'integer', minimum: 2009, maximum: 2025, description: 'Return metrics for a specific year instead of all-years cumulative' },
        min_officials: { type: 'integer', minimum: 1, default: 1 },
        sort: { type: 'string', enum: ['total', 'avg', 'officials', 'max_pay', 'yoy', 'name'], default: 'total' },
        order: { type: 'string', enum: ['desc', 'asc'] },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 25 },
        offset: { type: 'integer', minimum: 0, default: 0 },
      },
    },
  },
  {
    name: 'get_agency',
    title: 'Get Department / Agency Profile & Officials Roster',
    description:
      'Get cumulative and yearly officials payout history plus the reported officials roster for a specific agency and year.',
    inputSchema: {
      type: 'object',
      required: ['slug'],
      properties: {
        slug: { type: 'string', description: 'Agency slug from search_directory (e.g. bangko-sentral-ng-pilipinas)' },
        year: { type: 'integer', minimum: 2009, maximum: 2025, description: 'Roster year to inspect (defaults to agency latest reported year)' },
        roster_limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
      },
    },
  },
  {
    name: 'get_overview',
    title: 'Get Macro 17-Year Overview (2009–2025)',
    description:
      'Get headline totals, annual trends across Years 2009–2025, sector totals, top cumulative earners, and multi-board leaders.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_year_summary',
    title: 'Get Annual COA ROSA Snapshot for a Year',
    description:
      'Get total compensation, median/mean/P90 pay, pay component mix, sector breakdown, position tiers, top agencies, top officials, and source PDF URL for a specific year (2009–2025).',
    inputSchema: {
      type: 'object',
      required: ['year'],
      properties: {
        year: { type: 'integer', minimum: 2009, maximum: 2025 },
        top_limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
    },
  },
  {
    name: 'get_sectors_and_tiers',
    title: 'Get Sector & Position Tier Benchmarks',
    description:
      'Compare official compensation across NGAs, GOCCs, Water Districts, SUCs, and leadership position tiers (all years or a single year).',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2009, maximum: 2025 },
      },
    },
  },
  {
    name: 'get_regions',
    title: 'Get Regional Compensation (Water Districts & SUCs)',
    description:
      'Get regional compensation totals, Year 2025 averages, and medians for Philippine Water Districts and State Universities & Colleges.',
    inputSchema: {
      type: 'object',
      properties: {
        sector: { type: 'string', enum: ['Water Districts', 'SUCs'] },
      },
    },
  },
  {
    name: 'get_indirect_benefits',
    title: 'Get Indirect Benefits (Provident Fund & Foreign Service Allowances)',
    description:
      'Get Part V Indirect Benefits (Provident Fund in PHP and Foreign Service Allowances in USD) by agency across 2015–2025 plus top Year 2025 recipients.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2015, maximum: 2025 },
        q: { type: 'string', description: 'Optional filter by official or agency name/acronym (e.g. DFA, BSP, GSIS)' },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      },
    },
  },
  {
    name: 'get_sources_and_audit',
    title: 'Get Official COA Source PDFs, R2 Downloads & Cross-Check Audit',
    description:
      'Get the 17 official COA ROSA PDFs (2009–2025) with SHA-256 fingerprints, direct R2 PDF/Parquet/CSV download URLs, and automated reconciliation cross-checks.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2009, maximum: 2025 },
        status: { type: 'string', enum: ['EXACT', 'EXPLAINED', 'WARN'] },
      },
    },
  },
];

interface RpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function rpcResult(id: string | number | null | undefined, result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function rpcError(id: string | number | null | undefined, code: number, message: string) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

async function callTool(env: Env, origin: string, params: Record<string, unknown>) {
  const name = String(params?.name ?? '');
  const args = (params?.arguments ?? {}) as Record<string, unknown>;

  let data: unknown;
  switch (name) {
    case 'search_people':
      data = await searchPeople(env, origin, args);
      break;
    case 'get_person':
      data = await getPerson(env, origin, String(args.slug ?? ''), args.year as number | string | null);
      break;
    case 'search_directory':
      data = await searchDirectory(env, origin, args);
      break;
    case 'get_agency':
      data = await getAgency(
        env,
        origin,
        String(args.slug ?? ''),
        args.year as number | string | null,
        args.roster_limit as number | string | undefined
      );
      break;
    case 'get_overview':
      data = await getOverview(env, origin);
      break;
    case 'get_year_summary':
      data = await getYearSummary(
        env,
        origin,
        args.year as number | string,
        args.top_limit as number | string | undefined
      );
      break;
    case 'get_sectors_and_tiers':
      data = await getSectorsAndTiers(env, origin, args.year as number | string | null);
      break;
    case 'get_regions':
      data = await getRegions(env, origin, args.sector as string | undefined);
      break;
    case 'get_indirect_benefits':
      data = await getIndirectBenefits(env, origin, {
        year: args.year as number | string | null,
        q: args.q as string | undefined,
        limit: args.limit as number | string | undefined,
      });
      break;
    case 'get_sources_and_audit':
      data = await getSourcesAndAudit(env, origin, {
        year: args.year as number | string | null,
        status: args.status as string | undefined,
      });
      break;
    default:
      throw new ApiError(400, 'unknown_tool', `Unknown tool: ${name}`);
  }

  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

async function handleMessage(env: Env, origin: string, msg: RpcMessage): Promise<object | null> {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(msg?.id, -32600, 'Invalid Request: expected JSON-RPC 2.0 object with method');
  }

  const { id, method } = msg;
  const params = (msg.params ?? {}) as Record<string, unknown>;
  const isNotification = id === undefined;

  switch (method) {
    case 'initialize': {
      const requested = String(params.protocolVersion ?? LATEST_PROTOCOL);
      const protocolVersion = PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL;
      return rpcResult(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return isNotification ? null : rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, {
        tools: TOOLS.map(({ name, title, description, inputSchema }) => ({
          name,
          title,
          description,
          inputSchema,
        })),
      });
    case 'tools/call': {
      if (isNotification) return null;
      try {
        return rpcResult(id, await callTool(env, origin, params));
      } catch (e) {
        const msgText = e instanceof ApiError ? e.message : 'Tool execution failed.';
        return rpcError(id, -32602, msgText);
      }
    }
    default:
      if (isNotification) return null;
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

const JSON_HEADERS = {
  ...CORS_HEADERS,
  'Content-Type': 'application/json',
  'X-Content-Type-Options': 'nosniff',
};

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') return preflight();

  if (request.method !== 'POST') {
    return Response.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32000,
          message: 'This MCP server is stateless — send JSON-RPC messages via POST',
        },
      },
      { status: 405, headers: { ...CORS_HEADERS, Allow: 'POST, OPTIONS', 'X-Content-Type-Options': 'nosniff' } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(rpcError(null, -32700, 'Parse error: body is not valid JSON'), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const origin = new URL(request.url).origin;
  const messages: RpcMessage[] = Array.isArray(body) ? body : [body as RpcMessage];
  if (messages.length === 0 || messages.length > 20) {
    return Response.json(rpcError(null, -32600, 'Invalid Request: batch must contain 1–20 messages'), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const responses = (
    await Promise.all(messages.map((m) => handleMessage(env, origin, m)))
  ).filter((r): r is object => r !== null);

  if (responses.length === 0) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  const payload = Array.isArray(body) ? responses : responses[0];
  return Response.json(payload, { headers: JSON_HEADERS });
}
