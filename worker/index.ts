import { handlePublicApi, type Env } from './api';
import { handleMcp } from './mcp';
import { handleDocs } from './docs';

// Compact tuple from public/data/seo_agencies.json:
// [agency, sector, region, totalAll, payoutLatest, officialsLatest, firstYear, lastYear, totalRecords]
type AgencySeoTuple = [
  string,
  string,
  string,
  number,
  number | null,
  number | null,
  number,
  number,
  number,
];

const SITE_ORIGIN = 'https://salaries.bettergov.ph';
const SAFE_SLUG_RE = /^[a-z0-9-]+$/;

let cachedAgencySeo: Record<string, AgencySeoTuple> | null = null;

function fmtPhpCompact(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `₱${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `₱${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `₱${(v / 1e3).toFixed(1)}K`;
  return `₱${v.toFixed(2)}`;
}

async function getAgencySeoMap(
  env: Env,
  origin: string
): Promise<Record<string, AgencySeoTuple>> {
  if (cachedAgencySeo) return cachedAgencySeo;
  const res = await env.ASSETS.fetch(new Request(`${origin}/data/seo_agencies.json`));
  if (!res.ok) return {};
  cachedAgencySeo = (await res.json()) as Record<string, AgencySeoTuple>;
  return cachedAgencySeo;
}

function applySecurityHeaders(headers: Headers) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // TODO(security): style-src includes 'unsafe-inline' because existing React/Recharts
  // components use inline style attributes; script-src remains strictly 'self'.
  headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://salaries-assets.bettergov.ph; frame-ancestors 'none'; object-src 'none'; base-uri 'self';"
  );
}

interface PageMeta {
  title: string;
  description: string;
  canonical: string;
  status: number;
}

async function resolvePageMeta(
  pathname: string,
  env: Env,
  origin: string
): Promise<PageMeta> {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const parts = clean.split('/').filter(Boolean);

  if (parts.length === 0) {
    return {
      title: 'BetterGov.ph · COA Report on Salaries and Allowances (2009–2025)',
      description:
        'Explore 17 years of audited Commission on Audit (COA) compensation for Philippine government principal officers, executives, and governing board members across agencies, GOCCs, water districts, and SUCs (2009–2025).',
      canonical: `${SITE_ORIGIN}/`,
      status: 200,
    };
  }

  const head = parts[0].toLowerCase();

  if ((head === 'agencies' || head === 'departments') && parts[1]) {
    const slug = parts[1].toLowerCase();
    if (SAFE_SLUG_RE.test(slug)) {
      const seoMap = await getAgencySeoMap(env, origin);
      const entry = seoMap[slug];
      if (entry) {
        const [agency, sector, region, totalAll, payoutLatest, officialsLatest, firstYear, lastYear] =
          entry;
        const regionNote = region ? ` (${region})` : '';
        const latestNote =
          payoutLatest !== null
            ? ` Year ${lastYear} payout: ${fmtPhpCompact(payoutLatest)}${officialsLatest ? ` across ${officialsLatest} reported officials` : ''}.`
            : '';
        return {
          title: `${agency} — Salaries & Allowances (${firstYear}–${lastYear}) | BetterGov.ph`,
          description: `Audited COA ROSA compensation for principal officers, executives, and governing board members of ${agency} (${sector}${regionNote}), Years ${firstYear}–${lastYear}. Cumulative officials payout: ${fmtPhpCompact(totalAll)}.${latestNote}`,
          canonical: `${SITE_ORIGIN}/agencies/${slug}`,
          status: 200,
        };
      }
    }
    return {
      title: 'Agency Not Found — COA Salaries & Allowances | BetterGov.ph',
      description: 'The requested government agency page was not found in the COA ROSA 2009–2025 directory.',
      canonical: `${SITE_ORIGIN}/agencies`,
      status: 404,
    };
  }

  if (head === 'agencies' || head === 'departments') {
    return {
      title: 'Departments & Agencies Directory (1,558 Agencies) — COA ROSA | BetterGov.ph',
      description:
        'Browse dedicated compensation pages for 1,558 Philippine National Government Agencies, GOCCs, Water Districts, and SUCs covering senior officials and governing board members (2009–2025).',
      canonical: `${SITE_ORIGIN}/agencies`,
      status: 200,
    };
  }

  if ((head === 'people' || head === 'officials') && parts[1]) {
    const slug = parts[1].toLowerCase();
    if (SAFE_SLUG_RE.test(slug)) {
      return {
        title: 'Government Official Compensation Profile — COA ROSA | BetterGov.ph',
        description:
          'Multi-year audited COA Report on Salaries and Allowances (ROSA) compensation profile covering principal officers, executives, and governing board members (2009–2025).',
        canonical: `${SITE_ORIGIN}/people/${slug}`,
        status: 200,
      };
    }
    return {
      title: 'Official Profile Not Found — COA ROSA | BetterGov.ph',
      description: 'The requested government official profile was not found in the COA ROSA directory.',
      canonical: `${SITE_ORIGIN}/people`,
      status: 404,
    };
  }

  if (head === 'people' || head === 'officials') {
    return {
      title: 'People Directory — Search All 42,479 Government Officials | BetterGov.ph',
      description:
        'Search all 42,479 Philippine government officials reported in COA ROSA (2009–2025) by name, agency, acronym, position, or sector. Covers mostly principal officers, executives, and governing board members.',
      canonical: `${SITE_ORIGIN}/people`,
      status: 200,
    };
  }

  if (head === 'year' && parts[1]) {
    const yr = Number(parts[1]);
    if (Number.isInteger(yr) && yr >= 2009 && yr <= 2025) {
      return {
        title: `Year ${yr} Salaries & Allowances — COA ROSA | BetterGov.ph`,
        description: `Audited Commission on Audit (COA) Report on Salaries and Allowances for Year ${yr} covering senior officials, principal officers, and governing board members across Philippine government agencies.`,
        canonical: `${SITE_ORIGIN}/year/${yr}`,
        status: 200,
      };
    }
  }

  if (head === 'sectors') {
    return {
      title: 'Sectors & Position Tiers — COA Salaries & Allowances | BetterGov.ph',
      description: 'Compare senior official compensation across NGAs, GOCCs, Water Districts, SUCs, and leadership position tiers (2009–2025).',
      canonical: `${SITE_ORIGIN}/sectors`,
      status: 200,
    };
  }

  if (head === 'pay-mix' || head === 'components') {
    return {
      title: 'Pay Mix & Indirect Benefits — COA Salaries & Allowances | BetterGov.ph',
      description: 'Analyze Basic Salary, Allowances, Bonuses, Discretionary & EME, and Indirect Benefits (PHP & USD) across COA ROSA reports.',
      canonical: `${SITE_ORIGIN}/pay-mix`,
      status: 200,
    };
  }

  if (head === 'regions') {
    return {
      title: 'Regional Compensation (Water Districts & SUCs) — COA ROSA | BetterGov.ph',
      description: 'Regional breakdown of official compensation across Philippine Water Districts and State Universities & Colleges (2009–2025).',
      canonical: `${SITE_ORIGIN}/regions`,
      status: 200,
    };
  }

  if (head === 'sources') {
    return {
      title: 'Data Sources, PDFs & Parquet Downloads — COA ROSA | BetterGov.ph',
      description: 'Download official COA ROSA PDFs (2009–2025, with SHA-256 checksums), Apache Parquet tables, and CSV reports from Cloudflare R2.',
      canonical: `${SITE_ORIGIN}/sources`,
      status: 200,
    };
  }

  if (head === 'methodology') {
    return {
      title: 'Methodology & Cross-Checks — COA ROSA | BetterGov.ph',
      description: 'PDF extraction pipeline, Type3 font decoding, normalization rules, and automated cross-checks across 17 years (2009–2025) of COA ROSA reports.',
      canonical: `${SITE_ORIGIN}/methodology`,
      status: 200,
    };
  }

  return {
    title: 'BetterGov.ph · COA Report on Salaries and Allowances (2009–2025)',
    description:
      'Audited Commission on Audit (COA) compensation for Philippine government principal officers, executives, and governing board members (2009–2025).',
    canonical: `${SITE_ORIGIN}/`,
    status: 200,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Public REST API (/api/v1/*), stateless MCP server (/mcp), and API Docs (/docs)
    if (url.pathname === '/api/v1' || url.pathname.startsWith('/api/v1/')) {
      return handlePublicApi(request, env);
    }
    if (url.pathname === '/mcp' || url.pathname === '/mcp/') {
      return handleMcp(request, env);
    }
    if (url.pathname === '/docs' || url.pathname === '/docs/') {
      return handleDocs(request);
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      });
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const contentType = assetResponse.headers.get('content-type') || '';

    if (!contentType.includes('text/html')) {
      const passthrough = new Response(assetResponse.body, assetResponse);
      applySecurityHeaders(passthrough.headers);
      return passthrough;
    }

    const meta = await resolvePageMeta(url.pathname, env, url.origin);

    const rewritten = new HTMLRewriter()
      .on('title', {
        element(el) {
          el.setInnerContent(meta.title, { html: false });
        },
      })
      .on('meta[name="description"]', {
        element(el) {
          el.setAttribute('content', meta.description);
        },
      })
      .on('link[rel="canonical"]', {
        element(el) {
          el.setAttribute('href', meta.canonical);
        },
      })
      .on('meta[property="og:title"]', {
        element(el) {
          el.setAttribute('content', meta.title);
        },
      })
      .on('meta[property="og:description"]', {
        element(el) {
          el.setAttribute('content', meta.description);
        },
      })
      .on('meta[property="og:url"]', {
        element(el) {
          el.setAttribute('content', meta.canonical);
        },
      })
      .on('meta[property="og:image:alt"]', {
        element(el) {
          el.setAttribute('content', meta.title);
        },
      })
      .on('meta[name="twitter:title"]', {
        element(el) {
          el.setAttribute('content', meta.title);
        },
      })
      .on('meta[name="twitter:description"]', {
        element(el) {
          el.setAttribute('content', meta.description);
        },
      })
      .transform(assetResponse);

    const headers = new Headers(rewritten.headers);
    applySecurityHeaders(headers);

    return new Response(rewritten.body, {
      status: meta.status,
      headers,
    });
  },
};
