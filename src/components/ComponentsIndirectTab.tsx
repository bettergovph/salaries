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
import { Search } from 'lucide-react';
import type { OverviewData, SelectedYear } from '../types';
import { fmtInt, fmtPhpCompact, fmtPhpExact, fmtUsd, sectorBadgeClass } from '../utils/format';

interface Props {
  overview: OverviewData;
  selectedYear: SelectedYear;
}

export function ComponentsIndirectTab({ overview, selectedYear }: Props) {
  const [ibQuery, setIbQuery] = useState('');
  const latestYr = overview.latestYear ?? 2025;
  const isAllIb = selectedYear === 'ALL' || selectedYear < 2015;
  const ibLabel = isAllIb ? `All Years (2015–${latestYr})` : `Year ${selectedYear}`;

  const ibByAgencyForYear = useMemo(() => {
    if (isAllIb) {
      const agg = new Map<
        string,
        { year: number; unit: string; agency: string; sector: string; recipients: number; peso: number; usd: number; totalPhp: number }
      >();
      for (const r of overview.indirectByAgencyYearly) {
        const cur = agg.get(r.unit) ?? {
          year: 0,
          unit: r.unit,
          agency: r.agency,
          sector: r.sector,
          recipients: 0,
          peso: 0,
          usd: 0,
          totalPhp: 0,
        };
        cur.recipients += r.recipients;
        cur.peso += r.peso;
        cur.usd += r.usd;
        cur.totalPhp += r.totalPhp;
        agg.set(r.unit, cur);
      }
      return Array.from(agg.values())
        .sort((a, b) => b.totalPhp - a.totalPhp)
        .slice(0, 15);
    }
    return overview.indirectByAgencyYearly
      .filter((r) => r.year === selectedYear)
      .sort((a, b) => b.totalPhp - a.totalPhp)
      .slice(0, 15);
  }, [overview, selectedYear, isAllIb]);

  const ibYearlyTrend = useMemo(
    () =>
      overview.byYear
        .filter((y) => y.ibTotal !== null)
        .map((y) => ({
          year: String(y.year),
          totalM: Number(((y.ibTotal ?? 0) / 1e6).toFixed(1)),
          recipients: y.ibRecipients ?? 0,
        })),
    [overview]
  );

  const filteredIbLatest = useMemo(() => {
    const q = ibQuery.trim().toLowerCase();
    return overview.indirectTopLatest.filter(
      (r) =>
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.unit.toLowerCase().includes(q) ||
        r.agency.toLowerCase().includes(q)
    );
  }, [overview, ibQuery]);

  return (
    <div>
      {/* EME & Indirect Benefits Charts */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Top 12 Agencies by Discretionary &amp; EME Spend (Year {latestYr})</h2>
              <p className="card-subtitle">Extraordinary and Miscellaneous Expenses in ₱ Millions</p>
            </div>
          </div>
          <div className="card-body" style={{ height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={overview.topEmeLatest.slice(0, 12).map((e) => ({
                  name: e.acronym || e.agency.slice(0, 18),
                  emeM: Number((e.eme / 1e6).toFixed(2)),
                }))}
                margin={{ left: 10, right: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: number) => `₱${v}M`} />
                <YAxis type="category" dataKey="name" width={85} tick={{ fontSize: 11, fill: '#334155' }} />
                <Tooltip
                  formatter={(v) => [`₱${Number(v).toFixed(2)}M`, 'Discretionary & EME']}
                  contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12 }}
                />
                <Bar dataKey="emeM" fill="#c8102e" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Indirect Benefits Total Trend (2015–{latestYr})</h2>
              <p className="card-subtitle">Provident Fund, Foreign Service Allowances (Overseas/Quarters/Post) in ₱ Millions</p>
            </div>
          </div>
          <div className="card-body" style={{ height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ibYearlyTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: number) => `₱${v}M`} />
                <Tooltip
                  formatter={(v) => [`₱${Number(v).toFixed(1)}M`, 'Total Indirect Benefits']}
                  contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12 }}
                />
                <Bar dataKey="totalM" fill="#b8893a" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top EME Agencies Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Discretionary &amp; EME Leaders — Year {latestYr}</h2>
            <p className="card-subtitle">Agencies ranked by total Discretionary and Extraordinary &amp; Miscellaneous Expenses</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Agency</th>
                <th>Sector</th>
                <th className="num">Roles</th>
                <th className="num">Basic Salary</th>
                <th className="num">Allowances</th>
                <th className="num">Bonuses</th>
                <th className="num">Discretionary &amp; EME</th>
                <th className="num">Total Direct</th>
              </tr>
            </thead>
            <tbody>
              {overview.topEmeLatest.slice(0, 20).map((e) => (
                <tr key={e.acronym}>
                  <td>
                    <div className="cell-primary">{e.agency}</div>
                    <div className="cell-secondary">{e.acronym}</div>
                  </td>
                  <td>
                    <span className={sectorBadgeClass(e.sector)}>{e.sector}</span>
                  </td>
                  <td className="num">{fmtInt(e.roles)}</td>
                  <td className="num">{fmtPhpCompact(e.basic)}</td>
                  <td className="num">{fmtPhpCompact(e.allowances)}</td>
                  <td className="num">{fmtPhpCompact(e.bonuses)}</td>
                  <td className="num" style={{ fontWeight: 700, color: '#dc2626' }}>
                    {fmtPhpCompact(e.eme)}
                  </td>
                  <td className="num">{fmtPhpCompact(e.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Indirect Benefits by Agency */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Top 15 Agencies by Indirect Benefits — {ibLabel}</h2>
            <p className="card-subtitle">DFA dominates USD-denominated foreign service allowances; BSP &amp; GSIS lead Peso provident funds</p>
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
              {ibByAgencyForYear.map((a) => (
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

      {/* Top 100 Indirect Benefits Recipients Latest Year */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Top 100 Indirect Benefits Recipients — Year {latestYr}</h2>
            <p className="card-subtitle">Itemized Provident Fund (PHP) and Foreign Service Allowances (USD)</p>
          </div>
        </div>
        <div className="toolbar">
          <div className="search-box">
            <Search size={15} />
            <input
              type="text"
              placeholder="Search recipient name or agency (e.g. DFA, GSIS, BSP)..."
              value={ibQuery}
              onChange={(e) => setIbQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Official</th>
                <th>Unit</th>
                <th className="num">Provident (PHP)</th>
                <th className="num">Overseas (USD)</th>
                <th className="num">Quarters (USD)</th>
                <th className="num">Post (USD)</th>
                <th className="num">Grand Total (PHP)</th>
              </tr>
            </thead>
            <tbody>
              {filteredIbLatest.slice(0, 50).map((r, i) => (
                <tr key={`${r.rank}-${r.name}-${i}`}>
                  <td className="mono" style={{ color: '#64748b' }}>
                    {r.rank ?? i + 1}
                  </td>
                  <td className="cell-primary">{r.name}</td>
                  <td>
                    <span className="badge badge-other">{r.unit}</span>
                  </td>
                  <td className="num">{fmtPhpCompact(r.providentPhp)}</td>
                  <td className="num">{fmtUsd(r.overseasUsd)}</td>
                  <td className="num">{fmtUsd(r.quartersUsd)}</td>
                  <td className="num">{fmtUsd(r.postUsd)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {fmtPhpExact(r.grandTotalPhp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
