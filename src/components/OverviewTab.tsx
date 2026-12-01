import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Legend,
} from 'recharts';
import { ArrowRight, Award, Building2, Calendar, Info, TrendingUp, Users, Wallet } from 'lucide-react';
import type { DepartmentRecord, OverviewData } from '../types';
import { fmtInt, fmtPct, fmtPhpCompact, SECTOR_COLORS, sectorBadgeClass } from '../utils/format';
import { slugifyName } from '../utils/router';

interface Props {
  overview: OverviewData;
  departments: DepartmentRecord[];
  onOpenYear: (yr: number) => void;
  onSelectDepartment: (slug: string) => void;
  onOpenPersonByName: (name: string) => void;
  onJumpTab: (tab: string) => void;
}

export function OverviewTab({
  overview,
  departments,
  onOpenYear,
  onSelectDepartment,
  onOpenPersonByName,
  onJumpTab,
}: Props) {
  const [yearDirectoryMode, setYearDirectoryMode] = useState<'cards' | 'table'>('cards');

  const allStats = useMemo(() => {
    const total = overview.byYear.reduce((acc, y) => acc + (y.total || 0), 0);
    const totalOfficials = overview.byYear.reduce((acc, y) => acc + (y.officials || 0), 0);
    const totalIb = overview.byYear.reduce((acc, y) => acc + (y.ibTotal || 0), 0);
    const y2009 = overview.byYear.find((y) => y.year === 2009);
    const latestYr = overview.latestYear ?? 2025;
    const yLatest = overview.byYear.find((y) => y.year === latestYr) ?? overview.byYear[overview.byYear.length - 1];
    const span = y2009 && yLatest ? Math.max(1, yLatest.year - y2009.year) : 16;
    const cagr =
      y2009 && yLatest ? (Math.pow(yLatest.total / y2009.total, 1 / span) - 1) * 100 : null;
    const topCum = overview.topCumulative[0] ?? null;
    const topRegular = overview.topCumulative[1] ?? null;
    return {
      total,
      totalOfficials,
      totalIb,
      avgAnnual: total / Math.max(1, overview.byYear.length),
      cagr,
      latestYear: yLatest?.year ?? latestYr,
      latestTotal: yLatest?.total ?? 0,
      topCum,
      topRegular,
    };
  }, [overview]);

  const yearsDirectory = useMemo(() => {
    return overview.byYear
      .map((y, idx) => {
        const prev = idx > 0 ? overview.byYear[idx - 1] : null;
        const yoy =
          prev && prev.total > 0 && y.year - prev.year <= 2
            ? ((y.total - prev.total) / prev.total) * 100
            : null;
        return { ...y, yoy };
      })
      .reverse();
  }, [overview]);

  const payMixData = useMemo(
    () =>
      overview.byYear
        .filter((y) => y.year >= 2009 && y.basic !== null)
        .map((y) => ({
          year: String(y.year),
          Basic: Number(((y.basic ?? 0) / 1e9).toFixed(3)),
          Allowances: Number((((y.allowances ?? 0) + (y.pera ?? 0)) / 1e9).toFixed(3)),
          Bonuses: Number(((y.bonuses ?? 0) / 1e9).toFixed(3)),
          EME: Number(((y.eme ?? 0) / 1e9).toFixed(3)),
          CIF: Number(((y.cif ?? 0) / 1e9).toFixed(3)),
          Other: Number((((y.others ?? 0) + (y.priorAdj ?? 0)) / 1e9).toFixed(3)),
        })),
    [overview]
  );

  const sectorDisplay = useMemo(() => {
    const tot = overview.bySector.reduce((a, r) => a + r.total, 0) || 1;
    return overview.bySector.map((r) => ({ ...r, share: (r.total / tot) * 100 }));
  }, [overview]);

  const topAgencies = useMemo(
    () =>
      departments.slice(0, 10).map((d) => ({
        slug: d.slug,
        agency: d.agency,
        sector: d.sector,
        officials: d.totalRecords,
        total: d.totalAll,
        avg: d.avgAll,
      })),
    [departments]
  );

  return (
    <div>
      {/* Prominent Scope Notice: Mostly Senior Officials & Board Members */}
      <div className="ed-scope-banner">
        <Info size={16} className="ed-scope-icon" />
        <div>
          <strong>Coverage Note — Mostly Government Officials:</strong> COA&rsquo;s Report on Salaries and Allowances (ROSA) covers{' '}
          <strong>principal officers, department &amp; agency executives, and governing board members</strong> — it does{' '}
          <strong>not</strong> include rank-and-file civil servants or general government personnel.
        </div>
      </div>

      {/* Global All-Years KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span>All Years Total Direct Pay</span>
            <Wallet size={16} color="#0b4fd9" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(allStats.total)}</div>
          <div className="kpi-sub">
            {allStats.cagr !== null && (
              <span className="delta-up">+{allStats.cagr.toFixed(1)}% CAGR (09–{String(allStats.latestYear).slice(-2)})</span>
            )}
            <span>· + {fmtPhpCompact(allStats.totalIb)} indirect (15–{String(allStats.latestYear).slice(-2)})</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Total Official-Year Records</span>
            <Users size={16} color="#08286e" />
          </div>
          <div className="kpi-value">{fmtInt(allStats.totalOfficials)}</div>
          <div className="kpi-sub">
            <span>{overview.years.length} annual reports</span>
            <span>· {fmtInt(departments.length)} distinct agencies</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Avg Annual Reported Payout</span>
            <TrendingUp size={16} color="#4a6b5a" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(allStats.avgAnnual)}</div>
          <div className="kpi-sub">
            <span>Peak year (Year {allStats.latestYear}): {fmtPhpCompact(allStats.latestTotal)}</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Top Multi-Year Earner (09–{String(allStats.latestYear).slice(-2)})</span>
            <Award size={16} color="#b8893a" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(allStats.topRegular?.total ?? allStats.topCum?.total)}</div>
          <div className="kpi-sub">
            <span style={{ fontWeight: 600, color: '#0c1b33' }}>
              {allStats.topRegular?.name ?? allStats.topCum?.name}
            </span>
            <span>· 2010 outlier: {fmtPhpCompact(allStats.topCum?.total)}</span>
          </div>
        </div>
      </div>

      {/* Prominent Year Directory */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Calendar size={16} style={{ verticalAlign: -2, marginRight: 8, color: '#0b4fd9' }} />
              Explore by Year ({overview.years.length} Annual Reports)
            </h2>
            <p className="card-subtitle">
              Select any reporting year to inspect its full list of agencies, officials, pay mix, and indirect benefits
            </p>
          </div>
          <div className="pill-group">
            <button
              type="button"
              className={`pill-btn ${yearDirectoryMode === 'cards' ? 'active' : ''}`}
              onClick={() => setYearDirectoryMode('cards')}
            >
              Year Cards
            </button>
            <button
              type="button"
              className={`pill-btn ${yearDirectoryMode === 'table' ? 'active' : ''}`}
              onClick={() => setYearDirectoryMode('table')}
            >
              Annual Table
            </button>
          </div>
        </div>

        {yearDirectoryMode === 'cards' ? (
          <div className="ed-year-grid">
            {yearsDirectory.map((y) => (
              <button
                key={y.year}
                type="button"
                className="ed-year-card"
                onClick={() => onOpenYear(y.year)}
              >
                <div>
                  <div className="ed-year-card-top">
                    <span className="ed-year-card-cy">Year {y.year}</span>
                    {y.yoy !== null ? (
                      <span
                        className={`mono ${y.yoy >= 0 ? 'delta-up' : 'delta-down'}`}
                        style={{ fontSize: 11 }}
                      >
                        {fmtPct(y.yoy, true)}
                      </span>
                    ) : (
                      <span className="mono" style={{ fontSize: 10, color: '#8a95aa' }}>
                        ARCHIVE
                      </span>
                    )}
                  </div>
                  <div className="ed-year-card-total">{fmtPhpCompact(y.total)}</div>
                  <div className="ed-year-card-meta">
                    <span>{fmtInt(y.officials)} officials</span>
                    {y.agencies ? <span>{fmtInt(y.agencies)} agencies</span> : <span>Itemized</span>}
                  </div>
                </div>
                <div className="ed-year-card-cta">
                  <span>Open Year {y.year}</span>
                  <ArrowRight size={12} />
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Year</th>
                  <th className="num">Total Direct Pay</th>
                  <th className="num">YoY %</th>
                  <th className="num">Officials</th>
                  <th className="num">Agencies</th>
                  <th className="num">Median Pay</th>
                  <th>Highest Earner</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {yearsDirectory.map((y) => (
                  <tr
                    key={y.year}
                    className="clickable"
                    onClick={() => onOpenYear(y.year)}
                  >
                    <td className="mono" style={{ fontWeight: 700, color: '#0b4fd9' }}>
                      Year {y.year}
                    </td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {fmtPhpCompact(y.total)}
                    </td>
                    <td className="num">
                      {y.yoy === null ? (
                        '—'
                      ) : (
                        <span className={y.yoy >= 0 ? 'delta-up' : 'delta-down'}>
                          {fmtPct(y.yoy, true)}
                        </span>
                      )}
                    </td>
                    <td className="num">{fmtInt(y.officials)}</td>
                    <td className="num">{y.agencies ? fmtInt(y.agencies) : '—'}</td>
                    <td className="num">{fmtPhpCompact(y.median)}</td>
                    <td>
                      <div className="cell-primary" style={{ fontSize: 13 }}>
                        {y.topEarner}
                      </div>
                      <div className="cell-secondary">
                        {fmtPhpCompact(y.max)} {y.topEarnerUnit ? `· ${y.topEarnerUnit}` : ''}
                      </div>
                    </td>
                    <td className="num">
                      <span className="mono" style={{ fontSize: 11, fontWeight: 600, color: '#0b4fd9' }}>
                        OPEN →
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Macro 17-Year Charts Row */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Total Reported Compensation (2009–{allStats.latestYear})</h2>
              <p className="card-subtitle">Annual direct compensation in PHP billions — click any year to inspect its report</p>
            </div>
          </div>
          <div className="card-body" style={{ height: 310 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={overview.byYear.map((y) => ({
                  year: String(y.year),
                  yearNum: y.year,
                  totalB: Number((y.total / 1e9).toFixed(3)),
                  officials: y.officials,
                }))}
                onClick={(state) => {
                  const lbl = state?.activeLabel;
                  if (lbl) onOpenYear(Number(lbl));
                }}
              >
                <defs>
                  <linearGradient id="totalGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0b4fd9" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#0b4fd9" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#dbe3ef" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#2b3a55' }} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#2b3a55' }}
                  tickFormatter={(v: number) => `₱${v}B`}
                />
                <Tooltip
                  formatter={(value) => [`₱${Number(value).toFixed(2)}B`, 'Total Direct Pay']}
                  contentStyle={{ borderRadius: 0, border: '1px solid #9fb2cc', fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  dataKey="totalB"
                  stroke="#0b4fd9"
                  strokeWidth={2.5}
                  fill="url(#totalGrad)"
                  activeDot={{ r: 5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Pay Mix Evolution (2009–{allStats.latestYear})</h2>
              <p className="card-subtitle">Basic Salary vs. Allowances/PERA vs. Bonuses vs. Discretionary/EME &amp; CIF (₱ Billions)</p>
            </div>
          </div>
          <div className="card-body" style={{ height: 310 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={payMixData}
                onClick={(state) => {
                  const lbl = state?.activeLabel;
                  if (lbl) onOpenYear(Number(lbl));
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#dbe3ef" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#2b3a55' }} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#2b3a55' }}
                  tickFormatter={(v: number) => `₱${v}B`}
                />
                <Tooltip
                  formatter={(value, name) => [`₱${Number(value).toFixed(2)}B`, String(name)]}
                  contentStyle={{ borderRadius: 0, border: '1px solid #9fb2cc', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Basic" stackId="a" fill="#0b4fd9" />
                <Bar dataKey="Allowances" stackId="a" fill="#08286e" />
                <Bar dataKey="Bonuses" stackId="a" fill="#b8893a" />
                <Bar dataKey="EME" stackId="a" fill="#c8102e" />
                <Bar dataKey="CIF" stackId="a" fill="#8c0a20" />
                <Bar dataKey="Other" stackId="a" fill="#9fb2cc" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* All-Years Sector Distribution */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Sector Distribution (All Years 2009–{allStats.latestYear})</h2>
            <p className="card-subtitle">Cumulative share of reported compensation across Philippine government sectors</p>
          </div>
          <button className="btn" onClick={() => onJumpTab('sectors')}>
            Explore Sectors &amp; Tiers →
          </button>
        </div>
        <div className="card-body">
          <div className="stacked-bar" style={{ height: 18 }}>
            {sectorDisplay.map((s) => (
              <div
                key={s.sector}
                style={{
                  width: `${s.share}%`,
                  background: SECTOR_COLORS[s.sector] ?? '#64748b',
                }}
                title={`${s.sector}: ${fmtPhpCompact(s.total)} (${s.share.toFixed(1)}%)`}
              />
            ))}
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: 12,
              marginTop: 14,
            }}
          >
            {sectorDisplay.map((s) => (
              <div
                key={s.sector}
                style={{
                  padding: '12px 14px',
                  borderRadius: 0,
                  border: '1px solid #dbe3ef',
                  background: '#f4f7fc',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className={sectorBadgeClass(s.sector)}>{s.sector}</span>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                    {s.share.toFixed(1)}%
                  </span>
                </div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
                  {fmtPhpCompact(s.total)}
                </div>
                <div style={{ fontSize: 11, color: '#2b3a55', marginTop: 2 }}>
                  {fmtInt(s.agencies)} agencies · avg {fmtPhpCompact(s.mean)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* All-Time Top 10 Agencies & Top 10 Cumulative Earners */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <Building2 size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
                Top 10 Agencies — All Years (2009–{allStats.latestYear})
              </h2>
              <p className="card-subtitle">Click any agency to inspect its multi-year trend &amp; roster</p>
            </div>
            <button className="btn" onClick={() => onJumpTab('departments')}>
              All Agencies →
            </button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Department / Agency</th>
                  <th className="num">Role Records</th>
                  <th className="num">Total Payout</th>
                  <th className="num">Avg Pay</th>
                </tr>
              </thead>
              <tbody>
                {topAgencies.map((a) => (
                  <tr
                    key={a.slug}
                    className="clickable"
                    onClick={() => onSelectDepartment(a.slug)}
                  >
                    <td>
                      <a
                        href={`/agencies/${a.slug}`}
                        className="ed-row-link"
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onSelectDepartment(a.slug);
                        }}
                      >
                        {a.agency}
                      </a>
                      <div className="cell-secondary">
                        <span className={sectorBadgeClass(a.sector)}>{a.sector}</span>
                      </div>
                    </td>
                    <td className="num">{fmtInt(a.officials)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {fmtPhpCompact(a.total)}
                    </td>
                    <td className="num">{fmtPhpCompact(a.avg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <Award size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
                Top 10 Cumulative Earners (2009–{allStats.latestYear})
              </h2>
              <p className="card-subtitle">Multi-year cumulative totals matched by TIN &amp; name</p>
            </div>
            <button className="btn" onClick={() => onJumpTab('officials')}>
              Browse All Officials →
            </button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Official</th>
                  <th className="num">Yrs</th>
                  <th className="num">Cumulative Total</th>
                </tr>
              </thead>
              <tbody>
                {overview.topCumulative.slice(0, 10).map((p, idx) => (
                  <tr
                    key={`${p.name}-${idx}`}
                    className="clickable"
                    onClick={() => onOpenPersonByName(p.name)}
                  >
                    <td className="mono" style={{ color: '#2b3a55' }}>
                      {idx + 1}
                    </td>
                    <td>
                      <a
                        href={`/people/${slugifyName(p.name)}`}
                        className="ed-row-link"
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onOpenPersonByName(p.name);
                        }}
                      >
                        {p.name}
                      </a>
                      <div className="cell-secondary">
                        {p.firstYear}–{p.lastYear} · {(p.agencies ?? '').slice(0, 36)}
                      </div>
                    </td>
                    <td className="num">{p.years}</td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {fmtPhpCompact(p.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
