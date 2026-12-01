import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeft, Award, Building2, Download, Info, Search, TrendingUp, Users, Wallet } from 'lucide-react';
import type { DepartmentRecord, YearDataset } from '../types';
import {
  exportRowsToCsv,
  fmtInt,
  fmtPct,
  fmtPhpCompact,
  fmtPhpExact,
  sectorBadgeClass,
} from '../utils/format';
import { slugifyName } from '../utils/router';

interface Props {
  department: DepartmentRecord;
  allDepartments: DepartmentRecord[];
  yearData: YearDataset | null;
  rosterYear: number;
  loadingYear: boolean;
  onSelectRosterYear: (yr: number) => void;
  onBackToDepartments: () => void;
  onOpenDepartment: (slug: string) => void;
  onOpenPersonByName: (name: string) => void;
}

export function DepartmentPage({
  department,
  allDepartments,
  yearData,
  rosterYear,
  loadingYear,
  onSelectRosterYear,
  onBackToDepartments,
  onOpenDepartment,
  onOpenPersonByName,
}: Props) {
  const [rosterQuery, setRosterQuery] = useState('');

  const availableYears = useMemo(
    () => department.series.map((s) => s[0]).sort((a, b) => b - a),
    [department]
  );

  // If the currently hydrated rosterYear isn't in this agency's series, jump to its latest reported year
  useEffect(() => {
    if (availableYears.length > 0 && !availableYears.includes(rosterYear)) {
      onSelectRosterYear(availableYears[0]);
    }
  }, [department.slug, availableYears, rosterYear, onSelectRosterYear]);

  const effectiveYear = availableYears.includes(rosterYear)
    ? rosterYear
    : (availableYears[0] ?? department.lastYear);

  const activeSeriesEntry = useMemo(
    () => department.series.find((s) => s[0] === effectiveYear) ?? null,
    [department, effectiveYear]
  );

  const prevSeriesEntry = useMemo(
    () => department.series.find((s) => s[0] === effectiveYear - 1) ?? null,
    [department, effectiveYear]
  );

  const activeYoy = useMemo(() => {
    if (!activeSeriesEntry || !prevSeriesEntry || prevSeriesEntry[2] <= 0) return null;
    return ((activeSeriesEntry[2] - prevSeriesEntry[2]) / prevSeriesEntry[2]) * 100;
  }, [activeSeriesEntry, prevSeriesEntry]);

  const chartData = useMemo(
    () =>
      department.series.map(([yr, officials, total, avg]) => ({
        year: String(yr),
        yearNum: yr,
        totalM: Number((total / 1e6).toFixed(2)),
        officials,
        avgM: Number((avg / 1e6).toFixed(2)),
      })),
    [department]
  );

  const yearlyTable = useMemo(() => {
    return department.series
      .map(([yr, officials, total, avg], idx) => {
        const prev = idx > 0 ? department.series[idx - 1] : null;
        const yoy =
          prev && prev[2] > 0 && yr - prev[0] <= 2 ? ((total - prev[2]) / prev[2]) * 100 : null;
        return { year: yr, officials, total, avg, yoy };
      })
      .reverse();
  }, [department]);

  const roster = useMemo(() => {
    if (!yearData || yearData.year !== effectiveYear) return [];
    const q = rosterQuery.trim().toLowerCase();
    return yearData.agencyRows
      .filter((r) => r.agency === department.agency)
      .filter((r) =>
        !q
          ? true
          : r.name.toLowerCase().includes(q) ||
            r.position.toLowerCase().includes(q) ||
            r.tier.toLowerCase().includes(q)
      )
      .sort((a, b) => b.amount - a.amount);
  }, [yearData, effectiveYear, department.agency, rosterQuery]);

  const relatedAgencies = useMemo(() => {
    return allDepartments
      .filter((d) => d.sector === department.sector && d.slug !== department.slug)
      .slice(0, 8);
  }, [allDepartments, department]);

  return (
    <div>
      {/* Breadcrumb & Year Switcher Ribbon */}
      <div className="ed-year-subbar">
        <div className="ed-year-subbar-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <a
              href="/agencies"
              className="btn"
              style={{ textDecoration: 'none' }}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                onBackToDepartments();
              }}
            >
              <ArrowLeft size={14} /> Directory
            </a>
            <span className={sectorBadgeClass(department.sector)}>{department.sector}</span>
            {department.region && <span className="badge badge-other">{department.region}</span>}
            <span className="eyebrow" style={{ color: '#08286e' }}>
              YEARS {department.firstYear}–{department.lastYear} ({department.yearsReported} REPORTS)
            </span>
          </div>
        </div>

        <div className="ed-year-subbar-buttons" role="group" aria-label="Switch agency roster year">
          {availableYears.map((yr) => (
            <button
              key={yr}
              type="button"
              className={`ed-subyear-btn ${yr === effectiveYear ? 'active' : ''}`}
              onClick={() => onSelectRosterYear(yr)}
            >
              Year {yr}
            </button>
          ))}
        </div>
      </div>

      {/* Scope Notice */}
      <div className="ed-scope-banner">
        <Info size={16} className="ed-scope-icon" />
        <div>
          <strong>Officials Coverage Note:</strong> Figures below reflect COA ROSA compensation reported primarily for{' '}
          <strong>principal officers, executives, and governing board members</strong> of {department.agency} — rank-and-file employees are not included.
        </div>
      </div>

      {/* Agency KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span>Cumulative Payout ({department.firstYear}–{department.lastYear})</span>
            <Wallet size={16} color="#0b4fd9" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(department.totalAll)}</div>
          <div className="kpi-sub">
            <span>{fmtInt(department.totalRecords)} reported official-year roles</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Year {effectiveYear} Total Payout</span>
            <TrendingUp size={16} color="#4a6b5a" />
          </div>
          <div className="kpi-value">
            {fmtPhpCompact(activeSeriesEntry ? activeSeriesEntry[2] : department.payoutLatest)}
          </div>
          <div className="kpi-sub">
            {activeYoy !== null ? (
              <span className={activeYoy >= 0 ? 'delta-up' : 'delta-down'}>
                {fmtPct(activeYoy, true)} vs Year {effectiveYear - 1}
              </span>
            ) : (
              <span>Avg per official: {fmtPhpCompact(activeSeriesEntry?.[3] ?? department.avgAll)}</span>
            )}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Officials Reported (Year {effectiveYear})</span>
            <Users size={16} color="#08286e" />
          </div>
          <div className="kpi-value">{fmtInt(activeSeriesEntry ? activeSeriesEntry[1] : department.officialsLatest)}</div>
          <div className="kpi-sub">
            <span>All-years median: {fmtPhpCompact(department.medianAll)}</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>All-Time Peak Individual</span>
            <Award size={16} color="#b8893a" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(department.maxPay)}</div>
          <div className="kpi-sub">
            {department.topEarnerAll ? (
              <a
                href={`/people/${slugifyName(department.topEarnerAll)}`}
                className="ed-inline-link"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  onOpenPersonByName(department.topEarnerAll);
                }}
              >
                {department.topEarnerAll}
              </a>
            ) : (
              <span>—</span>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Year Trend Chart + Yearly Summary Table */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Annual Officials Payout History (₱ Millions)</h2>
              <p className="card-subtitle">Click any year on the chart to inspect that year&rsquo;s roster</p>
            </div>
          </div>
          <div className="card-body" style={{ height: 290 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                onClick={(state) => {
                  const lbl = state?.activeLabel;
                  if (lbl) onSelectRosterYear(Number(lbl));
                }}
              >
                <defs>
                  <linearGradient id="deptGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0b4fd9" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#0b4fd9" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#dbe3ef" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#2b3a55' }} />
                <YAxis tick={{ fontSize: 11, fill: '#2b3a55' }} tickFormatter={(v: number) => `₱${v}M`} />
                <Tooltip
                  formatter={(v) => [`₱${Number(v).toFixed(2)}M`, 'Total Direct Payout']}
                  contentStyle={{ borderRadius: 0, border: '1px solid #9fb2cc', fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  dataKey="totalM"
                  stroke="#0b4fd9"
                  strokeWidth={2.5}
                  fill="url(#deptGrad)"
                  activeDot={{ r: 5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Yearly Totals ({yearlyTable.length} years)</h2>
              <p className="card-subtitle">Select any year row to load its full officials roster below</p>
            </div>
          </div>
          <div className="table-wrap" style={{ maxHeight: 330, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Year</th>
                  <th className="num">Officials</th>
                  <th className="num">Total Payout</th>
                  <th className="num">Avg Pay</th>
                  <th className="num">YoY %</th>
                </tr>
              </thead>
              <tbody>
                {yearlyTable.map((row) => (
                  <tr
                    key={row.year}
                    className={`clickable ${row.year === effectiveYear ? 'is-selected-row' : ''}`}
                    onClick={() => onSelectRosterYear(row.year)}
                  >
                    <td className="mono" style={{ fontWeight: 700, color: '#0b4fd9' }}>
                      Year {row.year}
                    </td>
                    <td className="num">{fmtInt(row.officials)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {fmtPhpCompact(row.total)}
                    </td>
                    <td className="num">{fmtPhpCompact(row.avg)}</td>
                    <td className="num">
                      {row.yoy === null ? (
                        '—'
                      ) : (
                        <span className={row.yoy >= 0 ? 'delta-up' : 'delta-down'}>
                          {fmtPct(row.yoy, true)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Full Agency Roster Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Year {effectiveYear} Reported Officials Roster ({fmtInt(roster.length)} positions)
            </h2>
            <p className="card-subtitle">
              Principal officers, executives, and board members reported under {department.agency} — click any official for multi-year history
            </p>
          </div>
          <button
            type="button"
            className="btn"
            disabled={roster.length === 0}
            onClick={() =>
              exportRowsToCsv(
                roster,
                [
                  { key: 'name', label: 'Official' },
                  { key: 'position', label: 'Position' },
                  { key: 'tier', label: 'Position Tier' },
                  { key: 'amount', label: 'Reported Compensation (PHP)' },
                ],
                `coa_rosa_${department.slug}_${effectiveYear}.csv`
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
              placeholder={`Search Year ${effectiveYear} officials or positions in ${department.agency}...`}
              value={rosterQuery}
              onChange={(e) => setRosterQuery(e.target.value)}
            />
          </div>
        </div>

        {loadingYear || !yearData || yearData.year !== effectiveYear ? (
          <div className="loading-screen" style={{ minHeight: 200 }}>
            <div className="spinner" />
            <span>Loading Year {effectiveYear} agency roster...</span>
          </div>
        ) : roster.length === 0 ? (
          <div className="card-body">
            <p style={{ margin: 0, color: '#2b3a55' }}>
              No matching positions found for {department.agency} in Year {effectiveYear}.
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Official</th>
                  <th>Position</th>
                  <th>Tier</th>
                  <th className="num">Reported Compensation</th>
                </tr>
              </thead>
              <tbody>
                {roster.map((r, i) => (
                  <tr
                    key={`${r.name}-${r.position}-${i}`}
                    className="clickable"
                    onClick={() => onOpenPersonByName(r.name)}
                  >
                    <td className="mono" style={{ color: '#2b3a55' }}>
                      {i + 1}
                    </td>
                    <td>
                      <a
                        href={`/people/${slugifyName(r.name)}`}
                        className="ed-row-link"
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onOpenPersonByName(r.name);
                        }}
                      >
                        {r.name}
                      </a>
                    </td>
                    <td>{r.position || '—'}</td>
                    <td>
                      <span className="badge badge-other">{r.tier || 'Other'}</span>
                    </td>
                    <td className="num" style={{ fontWeight: 700 }}>
                      {fmtPhpExact(r.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Related Agencies in the Same Sector for Internal Discovery & SEO */}
      {relatedAgencies.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <Building2 size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
                Top Agencies in {department.sector}
              </h2>
              <p className="card-subtitle">Explore other high-payout agencies in the same government sector</p>
            </div>
          </div>
          <div className="ed-related-grid">
            {relatedAgencies.map((rel) => (
              <a
                key={rel.slug}
                href={`/agencies/${rel.slug}`}
                className="ed-related-card"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  onOpenDepartment(rel.slug);
                }}
              >
                <div className="cell-primary" style={{ fontSize: 13.5 }}>
                  {rel.agency}
                </div>
                <div className="ed-related-meta">
                  <span className="mono" style={{ fontWeight: 700, color: '#0b4fd9' }}>
                    {fmtPhpCompact(rel.totalAll)}
                  </span>
                  <span>
                    {rel.firstYear}–{rel.lastYear}
                  </span>
                </div>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
