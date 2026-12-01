import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { OverviewData, SelectedYear } from '../types';
import { fmtInt, fmtPct, fmtPhpCompact, SECTOR_COLORS, sectorBadgeClass } from '../utils/format';

interface Props {
  overview: OverviewData;
  selectedYear: SelectedYear;
}

export function SectorsTiersTab({ overview, selectedYear }: Props) {
  const sectorTrend = useMemo(() => {
    const byYr = new Map<number, Record<string, number | string>>();
    for (const r of overview.bySectorYearly) {
      if (!byYr.has(r.year)) byYr.set(r.year, { year: String(r.year) });
      byYr.get(r.year)![r.sector] = Number((r.total / 1e9).toFixed(3));
    }
    return Array.from(byYr.values());
  }, [overview]);

  const latestYr = overview.latestYear ?? 2025;
  const isAll = selectedYear === 'ALL' || selectedYear === 2002;
  const tierLabel = isAll ? `All Years (2009–${latestYr})` : `Year ${selectedYear}`;

  const tiersForYear = useMemo(() => {
    if (isAll) {
      const agg = new Map<
        string,
        { tier: string; roles: number; paidRoles: number; total: number; max: number; medianWeighted: number }
      >();
      for (const r of overview.byTierYearly) {
        const cur = agg.get(r.tier) ?? {
          tier: r.tier,
          roles: 0,
          paidRoles: 0,
          total: 0,
          max: 0,
          medianWeighted: 0,
        };
        cur.roles += r.roles;
        cur.paidRoles += r.paidRoles;
        cur.total += r.total;
        cur.max = Math.max(cur.max, r.max);
        cur.medianWeighted += r.median * r.roles;
        agg.set(r.tier, cur);
      }
      const rows = Array.from(agg.values()).map((c) => ({
        tier: c.tier,
        roles: c.roles,
        paidRoles: c.paidRoles,
        total: c.total,
        avgPaid: c.paidRoles > 0 ? c.total / c.paidRoles : 0,
        median: c.roles > 0 ? c.medianWeighted / c.roles : 0,
        max: c.max,
      }));
      const total = rows.reduce((a, r) => a + r.total, 0) || 1;
      return rows
        .map((r) => ({ ...r, share: (r.total / total) * 100 }))
        .sort((a, b) => b.avgPaid - a.avgPaid);
    }
    const rows = overview.byTierYearly.filter((t) => t.year === selectedYear);
    const total = rows.reduce((a, r) => a + r.total, 0) || 1;
    return rows
      .map((r) => ({ ...r, share: (r.total / total) * 100 }))
      .sort((a, b) => (b.avgPaid ?? 0) - (a.avgPaid ?? 0));
  }, [overview, selectedYear, isAll]);

  const sectorTotal = useMemo(() => overview.bySector.reduce((a, s) => a + s.total, 0) || 1, [overview]);

  return (
    <div>
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Sector Spending Growth (2009–{latestYr})</h2>
              <p className="card-subtitle">Stacked direct compensation across NGAs, GOCCs, Water Districts &amp; SUCs (₱ Billions)</p>
            </div>
          </div>
          <div className="card-body" style={{ height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sectorTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: number) => `₱${v}B`} />
                <Tooltip
                  formatter={(v, n) => [`₱${Number(v).toFixed(2)}B`, String(n)]}
                  contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {['NGAs', 'GOCCs', 'Water Districts', 'SUCs'].map((s) => (
                  <Area
                    key={s}
                    type="monotone"
                    dataKey={s}
                    stackId="1"
                    stroke={SECTOR_COLORS[s]}
                    fill={SECTOR_COLORS[s]}
                    fillOpacity={0.75}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Average Paid Compensation by Leadership Tier ({tierLabel})</h2>
              <p className="card-subtitle">Mean annual pay among paid roles (₱ Millions)</p>
            </div>
          </div>
          <div className="card-body" style={{ height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={tiersForYear
                  .filter((t) => t.tier !== 'Unspecified')
                  .slice(0, 10)
                  .map((t) => ({
                    tier: t.tier.length > 26 ? t.tier.slice(0, 24) + '…' : t.tier,
                    avgM: Number(((t.avgPaid ?? 0) / 1e6).toFixed(2)),
                  }))}
                margin={{ left: 20, right: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: number) => `₱${v}M`} />
                <YAxis type="category" dataKey="tier" width={165} tick={{ fontSize: 11, fill: '#334155' }} />
                <Tooltip
                  formatter={(v) => [`₱${Number(v).toFixed(2)}M`, 'Avg Pay (Paid Roles)']}
                  contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12 }}
                />
                <Bar dataKey="avgM" fill="#0b4fd9" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Sector Summary Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Sector / Group Summary (Years 2009–{latestYr} Cumulative)</h2>
            <p className="card-subtitle">Notice GOCCs have a 24.9% zero-pay appointment rate (largely ex-officio board seats)</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Sector / Group</th>
                <th className="num">Distinct Agencies</th>
                <th className="num">Role Records</th>
                <th className="num">Total Payout</th>
                <th className="num">Share</th>
                <th className="num">Mean Pay</th>
                <th className="num">Median Pay</th>
                <th className="num">P90 Pay</th>
                <th className="num">Zero-Pay %</th>
              </tr>
            </thead>
            <tbody>
              {overview.bySector.map((s) => (
                <tr key={s.sector}>
                  <td>
                    <span className={sectorBadgeClass(s.sector)}>{s.sector}</span>
                  </td>
                  <td className="num">{fmtInt(s.agencies)}</td>
                  <td className="num">{fmtInt(s.records)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {fmtPhpCompact(s.total)}
                  </td>
                  <td className="num">{fmtPct((s.total / sectorTotal) * 100)}</td>
                  <td className="num">{fmtPhpCompact(s.mean)}</td>
                  <td className="num">{fmtPhpCompact(s.median)}</td>
                  <td className="num">{fmtPhpCompact(s.p90)}</td>
                  <td className="num">{fmtPct((s.zeroPay / Math.max(1, s.records)) * 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Position Tiers Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">All Position Tiers — {tierLabel}</h2>
            <p className="card-subtitle">Sorted by average pay among paid roles</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Position Tier</th>
                <th className="num">Total Roles</th>
                <th className="num">Paid Roles</th>
                <th className="num">Total Payout</th>
                <th className="num">Share</th>
                <th className="num">Avg Pay (Paid)</th>
                <th className="num">Median Pay</th>
                <th className="num">Max Pay</th>
              </tr>
            </thead>
            <tbody>
              {tiersForYear.map((t) => (
                <tr key={t.tier}>
                  <td className="cell-primary">{t.tier}</td>
                  <td className="num">{fmtInt(t.roles)}</td>
                  <td className="num">{fmtInt(t.paidRoles)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {fmtPhpCompact(t.total)}
                  </td>
                  <td className="num">{fmtPct(t.share)}</td>
                  <td className="num">{fmtPhpCompact(t.avgPaid)}</td>
                  <td className="num">{fmtPhpCompact(t.median)}</td>
                  <td className="num">{fmtPhpCompact(t.max)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
