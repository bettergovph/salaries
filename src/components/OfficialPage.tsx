import { useEffect, useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeft, Award, Building2, Calendar, Info, TrendingUp, Wallet } from 'lucide-react';
import type { DepartmentRecord, PersonDirectoryRecord, YearDataset } from '../types';
import { fmtInt, fmtPhpCompact, fmtPhpExact, fmtUsd, sectorBadgeClass } from '../utils/format';

interface Props {
  person: PersonDirectoryRecord;
  departments: DepartmentRecord[];
  yearData: YearDataset | null;
  inspectYear: number;
  loadingYear: boolean;
  onSelectInspectYear: (yr: number) => void;
  onBackToPeople: () => void;
  onOpenDepartment: (slug: string) => void;
}

export function OfficialPage({
  person,
  departments,
  yearData,
  inspectYear,
  loadingYear,
  onSelectInspectYear,
  onBackToPeople,
  onOpenDepartment,
}: Props) {
  const personYearsDesc = useMemo(
    () => person.history.map((h) => h.year).sort((a, b) => b - a),
    [person]
  );

  useEffect(() => {
    if (personYearsDesc.length > 0 && !personYearsDesc.includes(inspectYear)) {
      onSelectInspectYear(personYearsDesc[0]);
    }
  }, [person.slug, personYearsDesc, inspectYear, onSelectInspectYear]);

  const effectiveYear = personYearsDesc.includes(inspectYear)
    ? inspectYear
    : (personYearsDesc[0] ?? person.lastYear);

  const deptByName = useMemo(() => {
    const map = new Map<string, DepartmentRecord>();
    for (const d of departments) {
      const key = d.agency.toUpperCase();
      if (!map.has(key)) map.set(key, d);
    }
    return map;
  }, [departments]);

  const yearRecord = useMemo(() => {
    if (!yearData || yearData.year !== effectiveYear) return null;
    const target = person.name.toUpperCase();
    return yearData.officials.find((o) => o.name.toUpperCase() === target) ?? null;
  }, [yearData, effectiveYear, person.name]);

  const rolesInYear = useMemo(() => {
    if (!yearData || yearData.year !== effectiveYear) return [];
    const target = person.name.toUpperCase();
    return yearData.agencyRows
      .filter((r) => r.name.toUpperCase() === target)
      .sort((a, b) => b.amount - a.amount);
  }, [yearData, effectiveYear, person.name]);

  const components = useMemo(() => {
    if (!yearRecord) return [];
    const list = [
      { label: 'Basic Salary', val: yearRecord.basic ?? 0, color: '#0b4fd9' },
      { label: 'PERA / ADCOM / Honorarium', val: yearRecord.pera ?? 0, color: '#0a44bd' },
      { label: 'Allowances', val: yearRecord.allowances ?? 0, color: '#08286e' },
      { label: 'Bonuses & Incentives', val: yearRecord.bonuses ?? 0, color: '#b8893a' },
      { label: "Prior Years' Adj.", val: yearRecord.priorAdj ?? 0, color: '#4a6b5a' },
      { label: 'Discretionary & EME', val: yearRecord.eme ?? 0, color: '#c8102e' },
    ];
    if ((yearRecord.cif ?? 0) > 0 || effectiveYear === 2010 || effectiveYear === 2012) {
      list.push({
        label: 'Confidential & Intelligence Fund',
        val: yearRecord.cif ?? 0,
        color: '#8c0a20',
      });
    }
    list.push({ label: 'Others', val: yearRecord.others ?? 0, color: '#8a95aa' });
    return list;
  }, [yearRecord, effectiveYear]);

  const compSum = useMemo(
    () => components.reduce((acc, c) => acc + Math.max(0, c.val), 0),
    [components]
  );

  const chartData = useMemo(
    () =>
      person.history.map((h) => ({
        year: String(h.year),
        amountM: Number((h.amount / 1e6).toFixed(3)),
      })),
    [person]
  );

  return (
    <div>
      {/* Breadcrumb & Year Switcher */}
      <div className="ed-year-subbar">
        <div className="ed-year-subbar-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <a
              href="/people"
              className="btn"
              style={{ textDecoration: 'none' }}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                onBackToPeople();
              }}
            >
              <ArrowLeft size={14} /> All Government Officials
            </a>
            <span className={sectorBadgeClass(person.sector)}>{person.sector}</span>
            <span className="badge badge-other">{person.tier}</span>
            <span className="eyebrow" style={{ color: '#08286e' }}>
              YEARS {person.firstYear}–{person.lastYear} ({person.yearsCount}{' '}
              {person.yearsCount === 1 ? 'REPORT' : 'REPORTS'})
            </span>
          </div>
        </div>

        <div className="ed-year-subbar-buttons" role="group" aria-label="Inspect official reporting year">
          {personYearsDesc.map((yr) => (
            <button
              key={yr}
              type="button"
              className={`ed-subyear-btn ${yr === effectiveYear ? 'active' : ''}`}
              onClick={() => onSelectInspectYear(yr)}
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
          <strong>Officials Coverage Note:</strong> COA ROSA reports gross-of-tax compensation primarily for{' '}
          <strong>principal officers, executives, and governing board members</strong>. Multi-year records are matched by normalized official name as published by COA.
        </div>
      </div>

      {/* Official KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span>Cumulative Pay ({person.firstYear}–{person.lastYear})</span>
            <Wallet size={16} color="#0b4fd9" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(person.total)}</div>
          <div className="kpi-sub">
            <span>{person.yearsCount} reported annual records</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Average Annual Pay</span>
            <TrendingUp size={16} color="#4a6b5a" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(person.avgAnnual)}</div>
          <div className="kpi-sub">
            <span>Across reported years</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Peak Single-Year Pay</span>
            <Award size={16} color="#b8893a" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(person.peakAmount)}</div>
          <div className="kpi-sub">
            <span>Year {person.peakYear}</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Latest Reported (Year {person.lastYear})</span>
            <Calendar size={16} color="#08286e" />
          </div>
          <div className="kpi-value">{fmtPhpCompact(person.latestAmount)}</div>
          <div className="kpi-sub">
            <span>{person.position || person.tier}</span>
          </div>
        </div>
      </div>

      {/* Multi-Year Chart + Yearly Compensation Table */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Annual Direct Compensation History (₱ Millions)</h2>
              <p className="card-subtitle">Click any bar to inspect that year&rsquo;s itemized breakdown</p>
            </div>
          </div>
          <div className="card-body" style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                onClick={(state) => {
                  const lbl = state?.activeLabel;
                  if (lbl) onSelectInspectYear(Number(lbl));
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#dbe3ef" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#2b3a55' }} />
                <YAxis tick={{ fontSize: 11, fill: '#2b3a55' }} tickFormatter={(v: number) => `₱${v}M`} />
                <Tooltip
                  formatter={(v) => [`₱${Number(v).toFixed(2)}M`, 'Total Direct Pay']}
                  contentStyle={{ borderRadius: 0, border: '1px solid #9fb2cc', fontSize: 12 }}
                />
                <Bar dataKey="amountM" fill="#0b4fd9" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Year-by-Year Reported Totals</h2>
              <p className="card-subtitle">Click any year to view its pay components and agency roles</p>
            </div>
          </div>
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Year</th>
                  <th className="num">COA Rank</th>
                  <th className="num">Roles</th>
                  <th className="num">Total Direct Pay</th>
                </tr>
              </thead>
              <tbody>
                {person.history
                  .slice()
                  .reverse()
                  .map((h) => (
                    <tr
                      key={h.year}
                      className={`clickable ${h.year === effectiveYear ? 'is-selected-row' : ''}`}
                      onClick={() => onSelectInspectYear(h.year)}
                    >
                      <td className="mono" style={{ fontWeight: 700, color: '#0b4fd9' }}>
                        Year {h.year}
                      </td>
                      <td className="num mono">{h.rank ? `#${fmtInt(h.rank)}` : '—'}</td>
                      <td className="num">{h.posCount}</td>
                      <td className="num" style={{ fontWeight: 700 }}>
                        {fmtPhpExact(h.amount)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Itemized Pay Breakdown + Agency Appointments for Inspected Year */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Year {effectiveYear} Pay Component Breakdown</h2>
              <p className="card-subtitle">
                Itemized Part VI direct compensation components (gross of tax)
              </p>
            </div>
          </div>
          <div className="card-body">
            {loadingYear || !yearData || yearData.year !== effectiveYear ? (
              <div className="loading-screen" style={{ minHeight: 160 }}>
                <div className="spinner" />
                <span>Loading Year {effectiveYear} itemized pay...</span>
              </div>
            ) : !yearRecord ? (
              <p style={{ margin: 0, color: '#2b3a55' }}>
                No itemized component record found for Year {effectiveYear}.
              </p>
            ) : (
              <>
                <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span className="eyebrow">TOTAL DIRECT PAY (YEAR {effectiveYear})</span>
                    <div className="kpi-value mono" style={{ fontSize: 26, marginTop: 4 }}>
                      {fmtPhpExact(yearRecord.total)}
                    </div>
                  </div>
                  {(yearRecord.ibPeso || yearRecord.ibUsd) ? (
                    <div style={{ textAlign: 'right' }}>
                      <span className="eyebrow">INDIRECT BENEFITS</span>
                      <div className="mono" style={{ fontSize: 14, fontWeight: 700, marginTop: 4 }}>
                        {yearRecord.ibPeso ? fmtPhpExact(yearRecord.ibPeso) : ''}
                        {yearRecord.ibPeso && yearRecord.ibUsd ? ' · ' : ''}
                        {yearRecord.ibUsd ? fmtUsd(yearRecord.ibUsd) : ''}
                      </div>
                    </div>
                  ) : null}
                </div>

                {compSum > 0 ? (
                  <>
                    <div className="stacked-bar" style={{ height: 14, marginBottom: 14 }}>
                      {components
                        .filter((c) => c.val > 0)
                        .map((c) => (
                          <div
                            key={c.label}
                            style={{ width: `${(c.val / compSum) * 100}%`, background: c.color }}
                            title={`${c.label}: ${fmtPhpExact(c.val)}`}
                          />
                        ))}
                    </div>
                    <div className="table-wrap" style={{ border: '1px solid #dbe3ef' }}>
                      <table className="data-table">
                        <tbody>
                          {components.map((c) => (
                            <tr key={c.label}>
                              <td>
                                <span className="legend-dot" style={{ background: c.color }} />
                                {c.label}
                              </td>
                              <td className="num" style={{ color: '#2b3a55' }}>
                                {((c.val / compSum) * 100).toFixed(1)}%
                              </td>
                              <td className="num" style={{ fontWeight: c.val > 0 ? 700 : 400 }}>
                                {fmtPhpExact(c.val)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p style={{ margin: 0, color: '#2b3a55', fontSize: 13 }}>
                    COA published aggregate total compensation only for Year {effectiveYear} (no sub-component breakdown).
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <Building2 size={15} style={{ verticalAlign: -2, marginRight: 6 }} />
                Agency Appointments in Year {effectiveYear}
              </h2>
              <p className="card-subtitle">Click any agency to open its full historical agency page</p>
            </div>
          </div>
          {loadingYear || !yearData || yearData.year !== effectiveYear ? (
            <div className="loading-screen" style={{ minHeight: 160 }}>
              <div className="spinner" />
              <span>Loading Year {effectiveYear} appointments...</span>
            </div>
          ) : rolesInYear.length === 0 ? (
            <div className="card-body">
              <p style={{ margin: 0, color: '#2b3a55', fontSize: 13 }}>
                Primary reported unit: <strong>{yearRecord?.agency || yearRecord?.unit || person.agency || '—'}</strong>
                {yearRecord?.position ? ` (${yearRecord.position})` : ''}.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Agency</th>
                    <th>Position</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {rolesInYear.map((r, i) => {
                    const matched = deptByName.get(r.agency.toUpperCase());
                    return (
                      <tr
                        key={`${r.agency}-${i}`}
                        className={matched ? 'clickable' : ''}
                        onClick={() => {
                          if (matched) onOpenDepartment(matched.slug);
                        }}
                      >
                        <td>
                          {matched ? (
                            <a
                              href={`/agencies/${matched.slug}`}
                              className="ed-row-link"
                              onClick={(e) => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                                e.preventDefault();
                                e.stopPropagation();
                                onOpenDepartment(matched.slug);
                              }}
                            >
                              {r.agency}
                            </a>
                          ) : (
                            <span className="cell-primary">{r.agency}</span>
                          )}
                        </td>
                        <td style={{ fontSize: 12.5 }}>{r.position || '—'}</td>
                        <td className="num" style={{ fontWeight: 700 }}>
                          {fmtPhpExact(r.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Agencies Served Across Career */}
      {person.agencies.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Agencies Served Across Archive ({person.agencies.length})</h2>
              <p className="card-subtitle">All government agencies and units linked to this official in COA ROSA reports</p>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {person.agencies.map((ag) => {
              const matched = deptByName.get(ag.toUpperCase());
              if (matched) {
                return (
                  <a
                    key={ag}
                    href={`/agencies/${matched.slug}`}
                    className="btn"
                    style={{ textDecoration: 'none' }}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      onOpenDepartment(matched.slug);
                    }}
                  >
                    {ag}
                  </a>
                );
              }
              return (
                <span key={ag} className="badge badge-other">
                  {ag}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
