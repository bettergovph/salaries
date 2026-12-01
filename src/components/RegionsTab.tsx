import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { OverviewData, SelectedYear } from '../types';
import { fmtInt, fmtPhpCompact, sectorBadgeClass } from '../utils/format';

interface Props {
  overview: OverviewData;
  selectedYear: SelectedYear;
}

export function RegionsTab({ overview, selectedYear }: Props) {
  const [sectorFilter, setSectorFilter] = useState<'ALL' | 'Water Districts' | 'SUCs'>('ALL');
  const useAll = selectedYear === 'ALL';
  const latestYr = overview.latestYear ?? 2025;

  const rows = useMemo(
    () =>
      overview.byRegion.filter((r) => (sectorFilter === 'ALL' ? true : r.sector === sectorFilter)),
    [overview, sectorFilter]
  );

  const chartData = useMemo(() => {
    const map = new Map<string, { region: string; wd: number; suc: number; total: number }>();
    for (const r of rows) {
      const cur = map.get(r.region) ?? { region: r.region, wd: 0, suc: 0, total: 0 };
      const val = (useAll ? r.totalAll : r.totalLatest) / 1e6;
      if (r.sector === 'Water Districts') cur.wd += val;
      else cur.suc += val;
      cur.total += val;
      map.set(r.region, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 18)
      .map((x) => ({
        region: x.region,
        'Water Districts': Number(x.wd.toFixed(1)),
        SUCs: Number(x.suc.toFixed(1)),
      }));
  }, [rows, useAll]);

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Regional Compensation — {useAll ? `All Years (2009–${latestYr})` : `Year ${latestYr}`} (Water Districts &amp; SUCs)
            </h2>
            <p className="card-subtitle">COA reports regional groupings for Water Districts and State Universities &amp; Colleges (₱ Millions)</p>
          </div>
          <div className="pill-group">
            {(['ALL', 'Water Districts', 'SUCs'] as const).map((s) => (
              <button
                key={s}
                className={`pill-btn ${sectorFilter === s ? 'active' : ''}`}
                onClick={() => setSectorFilter(s)}
              >
                {s === 'ALL' ? 'Both Sectors' : s}
              </button>
            ))}
          </div>
        </div>
        <div className="card-body" style={{ height: 340 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="region" tick={{ fontSize: 10, fill: '#475569' }} angle={-20} textAnchor="end" height={52} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: number) => `₱${v}M`} />
              <Tooltip
                formatter={(v, n) => [`₱${Number(v).toFixed(1)}M`, String(n)]}
                contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12 }}
              />
              <Bar dataKey="Water Districts" stackId="a" fill="#08286e" />
              <Bar dataKey="SUCs" stackId="a" fill="#4a6b5a" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Regional Breakdown Table ({rows.length} region-sector groups)</h2>
            <p className="card-subtitle">Cumulative 2009–{latestYr} payouts alongside Year {latestYr} averages &amp; medians</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Region</th>
                <th>Sector</th>
                <th className="num">Distinct Agencies</th>
                <th className="num">Role Records</th>
                <th className="num">2009–{latestYr} Total</th>
                <th className="num">Year {latestYr} Total</th>
                <th className="num">Year {latestYr} Avg</th>
                <th className="num">Year {latestYr} Median</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.region}-${r.sector}`}>
                  <td className="cell-primary">{r.region}</td>
                  <td>
                    <span className={sectorBadgeClass(r.sector)}>{r.sector}</span>
                  </td>
                  <td className="num">{fmtInt(r.agencies)}</td>
                  <td className="num">{fmtInt(r.records)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {fmtPhpCompact(r.totalAll)}
                  </td>
                  <td className="num">{fmtPhpCompact(r.totalLatest)}</td>
                  <td className="num">{fmtPhpCompact(r.avgLatest)}</td>
                  <td className="num">{fmtPhpCompact(r.medianLatest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
