import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  Building2,
  Download,
  ExternalLink,
  Search,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type { DepartmentRecord, OfficialRecord, OverviewData, YearDataset } from '../types';
import {
  exportRowsToCsv,
  fmtInt,
  fmtPct,
  fmtPhpCompact,
  fmtPhpExact,
  fmtUsd,
  SECTOR_COLORS,
  sectorBadgeClass,
} from '../utils/format';
import { slugifyName } from '../utils/router';

export type YearSubTab = 'summary' | 'agencies' | 'officials' | 'indirect';

interface Props {
  year: number;
  initialSubTab?: YearSubTab;
  sourcePdfUrl?: string;
  overview: OverviewData;
  departments: DepartmentRecord[];
  yearData: YearDataset | null;
  loadingYear: boolean;
  onSelectYear: (yr: number) => void;
  onBackToOverview: () => void;
  onOpenSources?: () => void;
  onSelectDepartment: (slug: string) => void;
  onSelectOfficial: (off: OfficialRecord) => void;
}

type AgencySortKey = 'total' | 'avg' | 'officials' | 'yoyPct' | 'agency';
type OfficialSortKey = 'rank' | 'name' | 'total' | 'basic' | 'bonuses' | 'eme' | 'posCount';

export function YearView({
  year,
  initialSubTab = 'summary',
  sourcePdfUrl,
  overview,
  departments,
  yearData,
  loadingYear,
  onSelectYear,
  onBackToOverview,
  onOpenSources,
  onSelectDepartment,
  onSelectOfficial,
}: Props) {
  const [subTab, setSubTab] = useState<YearSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Agencies filters
  const [agQuery, setAgQuery] = useState('');
  const [agSector, setAgSector] = useState('ALL');
  const [agSortKey, setAgSortKey] = useState<AgencySortKey>('total');
  const [agSortAsc, setAgSortAsc] = useState(false);
  const [agPage, setAgPage] = useState(0);

  // Officials filters
  const [offQuery, setOffQuery] = useState('');
  const [offSector, setOffSector] = useState('ALL');
  const [offTier, setOffTier] = useState('ALL');
  const [offHideZero, setOffHideZero] = useState(false);
  const [offSortKey, setOffSortKey] = useState<OfficialSortKey>('total');
  const [offSortAsc, setOffSortAsc] = useState(false);
  const [offPage, setOffPage] = useState(0);

  const yearsDesc = useMemo(() => overview.years.slice().reverse(), [overview]);
  const yrRow = useMemo(
    () => overview.byYear.find((y) => y.year === year) ?? overview.byYear[overview.byYear.length - 1],
    [overview, year]
  );
  const prevRow = useMemo(() => {
    const idx = overview.byYear.findIndex((y) => y.year === year);
    return idx > 0 ? overview.byYear[idx - 1] : null;
  }, [overview, year]);

  const yoyPct = useMemo(() => {
    if (!prevRow || !prevRow.total || year - prevRow.year > 2) return null;
    return ((yrRow.total - prevRow.total) / prevRow.total) * 100;
  }, [yrRow, prevRow, year]);

  const sectorForYear = useMemo(() => {
    const rows = overview.bySectorYearly.filter((s) => s.year === year);
    const tot = rows.reduce((a, r) => a + r.total, 0) || 1;
    return rows.map((r) => ({ ...r, share: (r.total / tot) * 100 }));
  }, [overview, year]);

  const tiersForYear = useMemo(() => {
    const rows = overview.byTierYearly.filter((t) => t.year === year);
    const tot = rows.reduce((a, r) => a + r.total, 0) || 1;
    return rows
      .map((r) => ({ ...r, share: (r.total / tot) * 100 }))
      .sort((a, b) => (b.avgPaid ?? 0) - (a.avgPaid ?? 0));
  }, [overview, year]);

  const agenciesForYear = useMemo(() => {
    const q = agQuery.trim().toLowerCase();
    const list = departments
      .map((d) => {
        const pt = d.series.find((s) => s[0] === year);
        if (!pt) return null;
        const prev = d.series.find((s) => s[0] === year - 1);
        const yoy = prev && prev[2] > 0 ? ((pt[2] - prev[2]) / prev[2]) * 100 : null;
        return {
          slug: d.slug,
          agency: d.agency,
          sector: d.sector,
          region: d.region,
          officials: pt[1],
          total: pt[2],
          avg: pt[3],
          yoyPct: yoy,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .filter((r) => (agSector === 'ALL' ? true : r.sector === agSector))
      .filter((r) => (!q ? true : r.agency.toLowerCase().includes(q) || r.region.toLowerCase().includes(q)));

    list.sort((a, b) => {
      let cmp = 0;
      if (agSortKey === 'agency') cmp = a.agency.localeCompare(b.agency);
      else cmp = Number(a[agSortKey] ?? -Infinity) - Number(b[agSortKey] ?? -Infinity);
      return agSortAsc ? cmp : -cmp;
    });
    return list;
  }, [departments, year, agQuery, agSector, agSortKey, agSortAsc]);

  const offTiers = useMemo(() => {
    if (!yearData) return [];
    return Array.from(new Set(yearData.officials.map((o) => o.tier).filter(Boolean))).sort();
  }, [yearData]);

  const officialsForYear = useMemo(() => {
    if (!yearData) return [];
    const q = offQuery.trim().toLowerCase();
    const list = yearData.officials.filter((o) => {
      if (offSector !== 'ALL' && o.sector !== offSector) return false;
      if (offTier !== 'ALL' && o.tier !== offTier) return false;
      if (offHideZero && o.total <= 0) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.unit.toLowerCase().includes(q) ||
        o.agency.toLowerCase().includes(q) ||
        o.position.toLowerCase().includes(q)
      );
    });
    list.sort((a, b) => {
      let cmp = 0;
      if (offSortKey === 'name') cmp = a.name.localeCompare(b.name);
      else cmp = Number(a[offSortKey] ?? -1) - Number(b[offSortKey] ?? -1);
      return offSortAsc ? cmp : -cmp;
    });
    return list;
  }, [yearData, offQuery, offSector, offTier, offHideZero, offSortKey, offSortAsc]);

  const indirectForYear = useMemo(
    () =>
      overview.indirectByAgencyYearly
        .filter((r) => r.year === year)
        .sort((a, b) => b.totalPhp - a.totalPhp),
    [overview, year]
  );

  const pageSize = 40;
  const agPages = Math.max(1, Math.ceil(agenciesForYear.length / pageSize));
  const safeAgPage = Math.min(agPage, agPages - 1);
  const offPages = Math.max(1, Math.ceil(officialsForYear.length / pageSize));
  const safeOffPage = Math.min(offPage, offPages - 1);

  const hasIndirect = indirectForYear.length > 0;
  const activeSubTab: YearSubTab = subTab === 'indirect' && !hasIndirect ? 'summary' : subTab;

  const payBreakdownForYear = useMemo(() => {
    if (yrRow.basic === null) return [];
    const items = [
      { label: 'Basic Salary', val: yrRow.basic ?? 0, color: '#0b4fd9' },
      { label: 'Allowances & PERA', val: (yrRow.allowances ?? 0) + (yrRow.pera ?? 0), color: '#08286e' },
      { label: 'Bonuses & Incentives', val: yrRow.bonuses ?? 0, color: '#b8893a' },
      { label: 'Discretionary & EME', val: yrRow.eme ?? 0, color: '#c8102e' },
    ];
    if ((yrRow.cif ?? 0) > 0) {
      items.push({
        label: 'Confidential & Intelligence Fund',
        val: yrRow.cif ?? 0,
        color: '#8c0a20',
      });
    }
    items.push({ label: 'Others & Prior Adj.', val: (yrRow.others ?? 0) + (yrRow.priorAdj ?? 0), color: '#9fb2cc' });
    const sum = items.reduce((a, x) => a + Math.max(0, x.val), 0) || 1;
    return items.map((x) => ({ ...x, pct: (x.val / sum) * 100 }));
  }, [yrRow]);

  return (
    <div>
      {/* Prominent Year Breadcrumb + Unmissable Year Selector Bar */}
      <div className="ed-year-subbar">
        <div className="ed-year-subbar-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={onBackToOverview}>
              <ArrowLeft size={14} /> Global Overview (All Years)
            </button>
            <div className="eyebrow" style={{ color: '#08286e' }}>
              ANNUAL REPORT / <strong>Year {year}</strong>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {sourcePdfUrl && (
              <a
                className="btn"
                href={sourcePdfUrl}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none' }}
              >
                Year {year} Source PDF <ExternalLink size={13} />
              </a>
            )}
            {onOpenSources && (
              <button type="button" className="btn" onClick={onOpenSources}>
                Sources &amp; Checksums
              </button>
            )}
          </div>
        </div>

        <div className="ed-year-subbar-buttons" role="group" aria-label="Switch Year">
          {yearsDesc.map((yr) => (
            <button
              key={yr}
              type="button"
              className={`ed-subyear-btn ${yr === year ? 'active' : ''}`}
              onClick={() => {
                onSelectYear(yr);
                setAgPage(0);
                setOffPage(0);
              }}
            >
              Year {yr}
            </button>
          ))}
        </div>
      </div>

      {/* Year KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span>Year {year} Total Direct Pay</span>
            <Wallet size={16} color="#0b4fd9" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(yrRow.total)}</div>
          <div className="kpi-sub">
            {yoyPct !== null ? (
              <span className={yoyPct >= 0 ? 'delta-up' : 'delta-down'}>
                {fmtPct(yoyPct, true)} vs Year {prevRow?.year}
              </span>
            ) : (
              <span>Earliest report in archive</span>
            )}
            {yrRow.ibTotal ? <span>· + {fmtPhpCompact(yrRow.ibTotal)} indirect</span> : null}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Officials Tracked</span>
            <Users size={16} color="#08286e" />
          </div>
          <div className="kpi-value">{fmtInt(yrRow.officials)}</div>
          <div className="kpi-sub">
            <span>
              {fmtInt(yrRow.zeroPay)} zero-pay ({fmtPct((yrRow.zeroPay / Math.max(1, yrRow.officials)) * 100)})
            </span>
            {yrRow.agencies ? <span>· {fmtInt(yrRow.agencies)} agencies</span> : null}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Mean &amp; Median Pay</span>
            <TrendingUp size={16} color="#4a6b5a" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(yrRow.mean)}</div>
          <div className="kpi-sub">
            <span>Median: {fmtPhpCompact(yrRow.median)}</span>
            <span>· P90: {fmtPhpCompact(yrRow.p90)}</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Highest Earner (Year {year})</span>
            <Award size={16} color="#b8893a" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(yrRow.max)}</div>
          <div className="kpi-sub">
            <span style={{ fontWeight: 600, color: '#0c1b33' }}>{yrRow.topEarner}</span>
            {yrRow.topEarnerUnit && <span className="badge badge-other">{yrRow.topEarnerUnit}</span>}
          </div>
        </div>
      </div>

      {/* Sub-Tabs within the Year View */}
      <div className="ed-subtabs">
        <button
          className={`ed-subtab ${activeSubTab === 'summary' ? 'active' : ''}`}
          onClick={() => setSubTab('summary')}
        >
          Year {year} Summary
        </button>
        <button
          className={`ed-subtab ${activeSubTab === 'agencies' ? 'active' : ''}`}
          disabled={year === 2002}
          onClick={() => setSubTab('agencies')}
        >
          Agencies ({fmtInt(agenciesForYear.length)})
        </button>
        <button
          className={`ed-subtab ${activeSubTab === 'officials' ? 'active' : ''}`}
          onClick={() => setSubTab('officials')}
        >
          All Officials ({fmtInt(yrRow.officials)})
        </button>
        {hasIndirect && (
          <button
            className={`ed-subtab ${activeSubTab === 'indirect' ? 'active' : ''}`}
            onClick={() => setSubTab('indirect')}
          >
            Indirect Benefits ({fmtInt(yrRow.ibRecipients ?? indirectForYear.length)})
          </button>
        )}
      </div>

      {/* SUB-TAB 1: CY Summary */}
      {activeSubTab === 'summary' && (
        <div>
          {/* Pay Component Mix + Sector Distribution */}
          <div className="grid-2">
            {payBreakdownForYear.length > 0 && (
              <div className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title">Year {year} Compensation Mix</h2>
                    <p className="card-subtitle">
                      Share of Basic Salary, Allowances, Bonuses, Discretionary/EME{(yrRow.cif ?? 0) > 0 ? ' & Confidential/Intelligence Fund' : ''}
                    </p>
                  </div>
                </div>
                <div className="card-body">
                  <div className="stacked-bar" style={{ height: 18 }}>
                    {payBreakdownForYear.map((c) => (
                      <div
                        key={c.label}
                        style={{ width: `${c.pct}%`, background: c.color }}
                        title={`${c.label}: ${fmtPhpCompact(c.val)} (${c.pct.toFixed(1)}%)`}
                      />
                    ))}
                  </div>
                  <div className="table-wrap" style={{ marginTop: 14 }}>
                    <table className="data-table">
                      <tbody>
                        {payBreakdownForYear.map((c) => (
                          <tr key={c.label}>
                            <td>
                              <span className="legend-dot" style={{ background: c.color }} />
                              {c.label}
                            </td>
                            <td className="num">{c.pct.toFixed(1)}%</td>
                            <td className="num" style={{ fontWeight: 700 }}>
                              {fmtPhpCompact(c.val)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {sectorForYear.length > 0 && (
              <div className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title">Year {year} Sector Distribution</h2>
                    <p className="card-subtitle">Total payout and average pay per role across sectors</p>
                  </div>
                </div>
                <div className="card-body">
                  <div className="stacked-bar" style={{ height: 18 }}>
                    {sectorForYear.map((s) => (
                      <div
                        key={s.sector}
                        style={{ width: `${s.share}%`, background: SECTOR_COLORS[s.sector] ?? '#64748b' }}
                      />
                    ))}
                  </div>
                  <div className="table-wrap" style={{ marginTop: 14 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Sector</th>
                          <th className="num">Agencies</th>
                          <th className="num">Share</th>
                          <th className="num">Total Payout</th>
                          <th className="num">Avg Pay</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sectorForYear.map((s) => (
                          <tr key={s.sector}>
                            <td>
                              <span className={sectorBadgeClass(s.sector)}>{s.sector}</span>
                            </td>
                            <td className="num">{fmtInt(s.agencies)}</td>
                            <td className="num">{s.share.toFixed(1)}%</td>
                            <td className="num" style={{ fontWeight: 700 }}>
                              {fmtPhpCompact(s.total)}
                            </td>
                            <td className="num">{fmtPhpCompact(s.mean)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Position Tiers Chart for this CY */}
          {tiersForYear.length > 0 && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Year {year} Average Pay by Position Tier</h2>
                  <p className="card-subtitle">Mean compensation among paid roles in ₱ Millions</p>
                </div>
              </div>
              <div className="card-body" style={{ height: 300 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    layout="vertical"
                    data={tiersForYear
                      .filter((t) => t.tier !== 'Unspecified')
                      .slice(0, 10)
                      .map((t) => ({
                        tier: t.tier.length > 28 ? t.tier.slice(0, 26) + '…' : t.tier,
                        avgM: Number(((t.avgPaid ?? 0) / 1e6).toFixed(2)),
                      }))}
                    margin={{ left: 24, right: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#dbe3ef" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: '#2b3a55' }} tickFormatter={(v: number) => `₱${v}M`} />
                    <YAxis type="category" dataKey="tier" width={180} tick={{ fontSize: 11, fill: '#0c1b33' }} />
                    <Tooltip
                      formatter={(v) => [`₱${Number(v).toFixed(2)}M`, 'Avg Pay (Paid Roles)']}
                      contentStyle={{ borderRadius: 0, border: '1px solid #9fb2cc', fontSize: 12 }}
                    />
                    <Bar dataKey="avgM" fill="#0b4fd9" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Top 12 Agencies & Top 12 Officials for this CY */}
          <div className="grid-2">
            {agenciesForYear.length > 0 && (
              <div className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title">
                      <Building2 size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
                      Top 12 Agencies — Year {year}
                    </h2>
                    <p className="card-subtitle">Click any agency to view its full Year {year} roster</p>
                  </div>
                  <button className="btn" onClick={() => setSubTab('agencies')}>
                    All {fmtInt(agenciesForYear.length)} →
                  </button>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Agency</th>
                        <th className="num">Officials</th>
                        <th className="num">Total Payout</th>
                        <th className="num">Avg Pay</th>
                      </tr>
                    </thead>
                    <tbody>
                      {agenciesForYear.slice(0, 12).map((a) => (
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
            )}

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">
                    <Award size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
                    Top 12 Officials — Year {year}
                  </h2>
                  <p className="card-subtitle">Click any official to view detailed pay breakdown</p>
                </div>
                <button className="btn" onClick={() => setSubTab('officials')}>
                  All {fmtInt(yrRow.officials)} →
                </button>
              </div>
              {loadingYear || !yearData ? (
                <div className="loading-screen" style={{ minHeight: 220 }}>
                  <div className="spinner" />
                  <span>Loading Year {year} officials...</span>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Official</th>
                        <th>Unit</th>
                        <th className="num">Total Direct</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yearData.officials.slice(0, 12).map((o, idx) => (
                        <tr
                          key={`${o.name}-${idx}`}
                          className="clickable"
                          onClick={() => onSelectOfficial(o)}
                        >
                          <td className="mono">{o.rank ?? idx + 1}</td>
                          <td>
                            <a
                              href={`/people/${slugifyName(o.name)}`}
                              className="ed-row-link"
                              onClick={(e) => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                                e.preventDefault();
                                e.stopPropagation();
                                onSelectOfficial(o);
                              }}
                            >
                              {o.name}
                            </a>
                            <div className="cell-secondary">{o.position || o.agency}</div>
                          </td>
                          <td>
                            <span className="badge badge-other">{o.unit || '—'}</span>
                          </td>
                          <td className="num" style={{ fontWeight: 700 }}>
                            {fmtPhpExact(o.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: CY Agencies */}
      {activeSubTab === 'agencies' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Year {year} Agencies ({fmtInt(agenciesForYear.length)})</h2>
              <p className="card-subtitle">Click any agency to inspect its historical trend &amp; full Year {year} roster</p>
            </div>
            <button
              className="btn"
              onClick={() =>
                exportRowsToCsv(
                  agenciesForYear,
                  [
                    { key: 'sector', label: 'Sector' },
                    { key: 'region', label: 'Region' },
                    { key: 'agency', label: 'Agency' },
                    { key: 'officials', label: 'Officials' },
                    { key: 'total', label: 'Total Payout' },
                    { key: 'avg', label: 'Average Pay' },
                    { key: 'yoyPct', label: 'YoY %' },
                  ],
                  `coa_rosa_agencies_${year}.csv`
                )
              }
            >
              <Download size={14} /> Export CSV
            </button>
          </div>
          <div className="toolbar">
            <div className="search-box">
              <Search size={15} />
              <input
                type="text"
                placeholder={`Search Year ${year} agencies, departments, water districts, or SUCs...`}
                value={agQuery}
                onChange={(e) => {
                  setAgQuery(e.target.value);
                  setAgPage(0);
                }}
              />
            </div>
            <select
              className="filter-select"
              value={agSector}
              onChange={(e) => {
                setAgSector(e.target.value);
                setAgPage(0);
              }}
            >
              <option value="ALL">All Sectors</option>
              <option value="NGAs">NGAs</option>
              <option value="GOCCs">GOCCs</option>
              <option value="Water Districts">Water Districts</option>
              <option value="SUCs">SUCs</option>
            </select>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th
                    className="sortable"
                    onClick={() => {
                      setAgSortAsc(agSortKey === 'agency' ? !agSortAsc : true);
                      setAgSortKey('agency');
                    }}
                  >
                    Agency {agSortKey === 'agency' && (agSortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </th>
                  <th>Sector</th>
                  <th
                    className="num sortable"
                    onClick={() => {
                      setAgSortAsc(agSortKey === 'officials' ? !agSortAsc : false);
                      setAgSortKey('officials');
                    }}
                  >
                    Officials {agSortKey === 'officials' && (agSortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </th>
                  <th
                    className="num sortable"
                    onClick={() => {
                      setAgSortAsc(agSortKey === 'total' ? !agSortAsc : false);
                      setAgSortKey('total');
                    }}
                  >
                    Total Payout {agSortKey === 'total' && (agSortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </th>
                  <th
                    className="num sortable"
                    onClick={() => {
                      setAgSortAsc(agSortKey === 'avg' ? !agSortAsc : false);
                      setAgSortKey('avg');
                    }}
                  >
                    Avg Pay {agSortKey === 'avg' && (agSortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </th>
                  <th
                    className="num sortable"
                    onClick={() => {
                      setAgSortAsc(agSortKey === 'yoyPct' ? !agSortAsc : false);
                      setAgSortKey('yoyPct');
                    }}
                  >
                    YoY % {agSortKey === 'yoyPct' && (agSortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {agenciesForYear.slice(safeAgPage * pageSize, (safeAgPage + 1) * pageSize).map((a) => (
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
                      {a.region && <div className="cell-secondary">{a.region}</div>}
                    </td>
                    <td>
                      <span className={sectorBadgeClass(a.sector)}>{a.sector}</span>
                    </td>
                    <td className="num">{fmtInt(a.officials)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {fmtPhpCompact(a.total)}
                    </td>
                    <td className="num">{fmtPhpCompact(a.avg)}</td>
                    <td className="num">
                      {a.yoyPct === null ? (
                        '—'
                      ) : (
                        <span className={a.yoyPct >= 0 ? 'delta-up' : 'delta-down'}>
                          {fmtPct(a.yoyPct, true)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span>
              Showing {agenciesForYear.length ? safeAgPage * pageSize + 1 : 0}–
              {Math.min((safeAgPage + 1) * pageSize, agenciesForYear.length)} of {fmtInt(agenciesForYear.length)} agencies
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn" disabled={safeAgPage === 0} onClick={() => setAgPage(safeAgPage - 1)}>
                Prev
              </button>
              <span style={{ padding: '7px 8px' }}>
                Page {safeAgPage + 1} / {agPages}
              </span>
              <button className="btn" disabled={safeAgPage >= agPages - 1} onClick={() => setAgPage(safeAgPage + 1)}>
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: CY Officials */}
      {activeSubTab === 'officials' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Year {year} Officials ({fmtInt(officialsForYear.length)} records)
              </h2>
              <p className="card-subtitle">Click any official to view their complete pay component breakdown</p>
            </div>
            <button
              className="btn"
              onClick={() =>
                exportRowsToCsv(
                  officialsForYear,
                  [
                    { key: 'rank', label: 'Rank' },
                    { key: 'name', label: 'Name' },
                    { key: 'unit', label: 'Unit' },
                    { key: 'agency', label: 'Agency' },
                    { key: 'sector', label: 'Sector' },
                    { key: 'position', label: 'Position' },
                    { key: 'total', label: 'Total Direct' },
                    { key: 'basic', label: 'Basic Salary' },
                    { key: 'allowances', label: 'Allowances' },
                    { key: 'bonuses', label: 'Bonuses' },
                    { key: 'eme', label: 'Discretionary & EME' },
                    { key: 'cif', label: 'Confidential & Intelligence Fund' },
                  ],
                  `coa_rosa_officials_${year}.csv`
                )
              }
            >
              <Download size={14} /> Export CSV
            </button>
          </div>
          <div className="toolbar">
            <div className="search-box">
              <Search size={15} />
              <input
                type="text"
                placeholder={`Search Year ${year} officials by name, agency, acronym, or position...`}
                value={offQuery}
                onChange={(e) => {
                  setOffQuery(e.target.value);
                  setOffPage(0);
                }}
              />
            </div>
            <select
              className="filter-select"
              value={offSector}
              onChange={(e) => {
                setOffSector(e.target.value);
                setOffPage(0);
              }}
            >
              <option value="ALL">All Sectors</option>
              <option value="NGAs">NGAs</option>
              <option value="GOCCs">GOCCs</option>
              <option value="Water Districts">Water Districts</option>
              <option value="SUCs">SUCs</option>
            </select>
            <select
              className="filter-select"
              value={offTier}
              onChange={(e) => {
                setOffTier(e.target.value);
                setOffPage(0);
              }}
            >
              <option value="ALL">All Position Tiers</option>
              {offTiers.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={offHideZero}
                onChange={(e) => {
                  setOffHideZero(e.target.checked);
                  setOffPage(0);
                }}
              />
              Hide ₱0.00
            </label>
          </div>
          {loadingYear ? (
            <div className="loading-screen" style={{ minHeight: 240 }}>
              <div className="spinner" />
              <span>Loading Year {year} officials...</span>
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th
                        className="sortable"
                        onClick={() => {
                          setOffSortAsc(offSortKey === 'rank' ? !offSortAsc : true);
                          setOffSortKey('rank');
                        }}
                      >
                        Rank
                      </th>
                      <th
                        className="sortable"
                        onClick={() => {
                          setOffSortAsc(offSortKey === 'name' ? !offSortAsc : true);
                          setOffSortKey('name');
                        }}
                      >
                        Official &amp; Position
                      </th>
                      <th>Agency / Sector</th>
                      <th className="num">Basic</th>
                      <th className="num">Bonuses</th>
                      <th className="num">EME</th>
                      <th
                        className="num sortable"
                        onClick={() => {
                          setOffSortAsc(offSortKey === 'total' ? !offSortAsc : false);
                          setOffSortKey('total');
                        }}
                      >
                        Total Direct
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {officialsForYear.slice(safeOffPage * pageSize, (safeOffPage + 1) * pageSize).map((o, i) => (
                      <tr
                        key={`${o.rank}-${o.name}-${i}`}
                        className="clickable"
                        onClick={() => onSelectOfficial(o)}
                      >
                        <td className="mono">{o.rank ?? '—'}</td>
                        <td>
                          <a
                            href={`/people/${slugifyName(o.name)}`}
                            className="ed-row-link"
                            onClick={(e) => {
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                              e.preventDefault();
                              e.stopPropagation();
                              onSelectOfficial(o);
                            }}
                          >
                            {o.name}
                          </a>
                          <div className="cell-secondary">{o.position || o.tier}</div>
                        </td>
                        <td>
                          <div className="cell-primary" style={{ fontSize: 12 }}>
                            {o.unit || o.agency || '—'}
                          </div>
                          <div className="cell-secondary">
                            <span className={sectorBadgeClass(o.sector)}>{o.sector}</span>
                          </div>
                        </td>
                        <td className="num">{fmtPhpCompact(o.basic)}</td>
                        <td className="num">{fmtPhpCompact(o.bonuses)}</td>
                        <td className="num">{fmtPhpCompact(o.eme)}</td>
                        <td className="num" style={{ fontWeight: 700 }}>
                          {fmtPhpExact(o.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pagination">
                <span>
                  Showing {officialsForYear.length ? safeOffPage * pageSize + 1 : 0}–
                  {Math.min((safeOffPage + 1) * pageSize, officialsForYear.length)} of {fmtInt(officialsForYear.length)} officials
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn" disabled={safeOffPage === 0} onClick={() => setOffPage(safeOffPage - 1)}>
                    Prev
                  </button>
                  <span style={{ padding: '7px 8px' }}>
                    Page {safeOffPage + 1} / {offPages}
                  </span>
                  <button className="btn" disabled={safeOffPage >= offPages - 1} onClick={() => setOffPage(safeOffPage + 1)}>
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* SUB-TAB 4: Indirect Benefits for this CY */}
      {activeSubTab === 'indirect' && hasIndirect && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Year {year} Indirect Benefits by Agency ({indirectForYear.length} agencies)</h2>
              <p className="card-subtitle">Provident Fund (PHP) and Foreign Service Allowances (USD &amp; Converted PHP)</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Agency</th>
                  <th>Sector</th>
                  <th className="num">Recipients</th>
                  <th className="num">Peso Benefits</th>
                  <th className="num">USD Benefits</th>
                  <th className="num">Grand Total (PHP)</th>
                </tr>
              </thead>
              <tbody>
                {indirectForYear.map((a) => (
                  <tr key={`${a.year}-${a.unit}`}>
                    <td>
                      <div className="cell-primary">{a.agency}</div>
                      <div className="cell-secondary">{a.unit}</div>
                    </td>
                    <td>
                      <span className={sectorBadgeClass(a.sector)}>{a.sector}</span>
                    </td>
                    <td className="num">{fmtInt(a.recipients)}</td>
                    <td className="num">{fmtPhpCompact(a.peso)}</td>
                    <td className="num">{fmtUsd(a.usd)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {fmtPhpCompact(a.totalPhp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
