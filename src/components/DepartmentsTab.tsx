import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Search } from 'lucide-react';
import type { DepartmentRecord, SelectedYear } from '../types';
import { exportRowsToCsv, fmtInt, fmtPct, fmtPhpCompact, sectorBadgeClass } from '../utils/format';

interface Props {
  departments: DepartmentRecord[];
  selectedYear: SelectedYear;
  onSelectYear: (yr: SelectedYear) => void;
  onSelectDepartment: (slug: string) => void;
}

type SortKey = 'total' | 'avg' | 'officials' | 'maxPay' | 'yoyPct' | 'agency';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function DepartmentsTab({ departments, selectedYear, onSelectYear, onSelectDepartment }: Props) {
  const [query, setQuery] = useState('');
  const [letter, setLetter] = useState('ALL');
  const [sector, setSector] = useState('ALL');
  const [minOfficials, setMinOfficials] = useState(1);
  const [sortKey, setSortKey] = useState<SortKey>('total');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 40;

  const effectiveMode: 'year' | 'all' = selectedYear === 'ALL' || selectedYear === 2002 ? 'all' : 'year';

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const mapped = departments
      .map((d) => {
        if (effectiveMode === 'year' && typeof selectedYear === 'number') {
          const pt = d.series.find((s) => s[0] === selectedYear);
          if (!pt) return null;
          const prev = d.series.find((s) => s[0] === selectedYear - 1);
          const yoy = prev && prev[2] > 0 ? ((pt[2] - prev[2]) / prev[2]) * 100 : null;
          return {
            slug: d.slug,
            agency: d.agency,
            sector: d.sector,
            region: d.region,
            officials: pt[1],
            total: pt[2],
            avg: pt[3],
            maxPay: d.maxPay,
            yearsReported: d.yearsReported,
            yoyPct: yoy,
          };
        }
        return {
          slug: d.slug,
          agency: d.agency,
          sector: d.sector,
          region: d.region,
          officials: d.totalRecords,
          total: d.totalAll,
          avg: d.avgAll,
          maxPay: d.maxPay,
          yearsReported: d.yearsReported,
          yoyPct: d.yoyPct,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .filter((r) => (letter === 'ALL' ? true : r.agency.trim().toUpperCase().startsWith(letter)))
      .filter((r) => (sector === 'ALL' ? true : r.sector === sector))
      .filter((r) => r.officials >= minOfficials)
      .filter((r) => (!q ? true : r.agency.toLowerCase().includes(q) || r.region.toLowerCase().includes(q)));

    mapped.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'agency') {
        cmp = a.agency.localeCompare(b.agency);
      } else {
        const av = a[sortKey] ?? -Infinity;
        const bv = b[sortKey] ?? -Infinity;
        cmp = Number(av) - Number(bv);
      }
      return sortAsc ? cmp : -cmp;
    });
    return mapped;
  }, [departments, effectiveMode, selectedYear, query, letter, sector, minOfficials, sortKey, sortAsc]);

  const maxTotal = useMemo(() => (rows.length ? Math.max(...rows.map((r) => r.total), 1) : 1), [rows]);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = rows.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(k);
      setSortAsc(k === 'agency');
    }
    setPage(0);
  };

  const renderSortIcon = (k: SortKey) => {
    if (sortKey !== k) return null;
    return sortAsc ? <ArrowUp size={12} style={{ marginLeft: 4 }} /> : <ArrowDown size={12} style={{ marginLeft: 4 }} />;
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">
            Directory — Departments &amp; Agencies ({fmtInt(rows.length)} matched)
          </h2>
          <p className="card-subtitle">
            Reported compensation for principal officers, executives, and governing board members — click any agency to open its dedicated page
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="pill-group">
            <button
              className={`pill-btn ${effectiveMode === 'all' ? 'active' : ''}`}
              onClick={() => {
                onSelectYear('ALL');
                setPage(0);
              }}
            >
              All Years (2009–2024)
            </button>
            <button
              className={`pill-btn ${effectiveMode === 'year' ? 'active' : ''}`}
              onClick={() => {
                if (selectedYear === 'ALL' || selectedYear === 2002) onSelectYear(2024);
                setPage(0);
              }}
            >
              {typeof selectedYear === 'number' && selectedYear !== 2002 ? `Year ${selectedYear}` : 'Year 2024'}
            </button>
          </div>
          <button
            className="btn"
            onClick={() =>
              exportRowsToCsv(
                rows,
                [
                  { key: 'sector', label: 'Sector' },
                  { key: 'region', label: 'Region' },
                  { key: 'agency', label: 'Department / Agency' },
                  { key: 'officials', label: effectiveMode === 'year' ? 'Officials' : 'Role Records' },
                  { key: 'total', label: 'Total Payout (PHP)' },
                  { key: 'avg', label: 'Average Pay (PHP)' },
                  { key: 'maxPay', label: 'All-Time Max Pay (PHP)' },
                  { key: 'yoyPct', label: 'YoY Growth %' },
                ],
                `coa_rosa_departments_${effectiveMode === 'year' ? selectedYear : 'all_time'}.csv`
              )
            }
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <Search size={15} />
          <input
            type="text"
            placeholder="Search department, agency, water district, university, or region..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
        </div>
        <select
          className="filter-select"
          value={sector}
          onChange={(e) => {
            setSector(e.target.value);
            setPage(0);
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
          value={minOfficials}
          onChange={(e) => {
            setMinOfficials(Number(e.target.value));
            setPage(0);
          }}
        >
          <option value={1}>Min 1 official</option>
          <option value={5}>Min 5 officials</option>
          <option value={15}>Min 15 officials</option>
          <option value={30}>Min 30 officials</option>
        </select>
      </div>

      {/* Alphabetical First-Character Filter Bar */}
      <div className="ed-alpha-bar" role="group" aria-label="Filter agencies by first letter">
        <button
          type="button"
          className={`ed-alpha-btn ${letter === 'ALL' ? 'active' : ''}`}
          onClick={() => {
            setLetter('ALL');
            setPage(0);
          }}
        >
          ALL
        </button>
        {ALPHABET.map((ch) => (
          <button
            key={ch}
            type="button"
            className={`ed-alpha-btn ${letter === ch ? 'active' : ''}`}
            onClick={() => {
              setLetter(ch);
              setPage(0);
            }}
          >
            {ch}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="card-body">
          <p style={{ margin: 0, color: '#2b3a55' }}>
            No agencies matched your current search and filters. Try selecting ALL or clearing your search.
          </p>
        </div>
      ) : (
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th className="sortable" onClick={() => toggleSort('agency')}>
                Department / Agency {renderSortIcon('agency')}
              </th>
              <th>Sector</th>
              <th className="num sortable" onClick={() => toggleSort('officials')}>
                {effectiveMode === 'year' ? 'Officials' : 'Role Records'} {renderSortIcon('officials')}
              </th>
              <th className="num sortable" onClick={() => toggleSort('total')}>
                Total Payout {renderSortIcon('total')}
              </th>
              <th className="num sortable" onClick={() => toggleSort('avg')}>
                Avg Pay {renderSortIcon('avg')}
              </th>
              <th className="num sortable" onClick={() => toggleSort('maxPay')}>
                Peak Individual {renderSortIcon('maxPay')}
              </th>
              <th className="num sortable" onClick={() => toggleSort('yoyPct')}>
                YoY % {renderSortIcon('yoyPct')}
              </th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => (
              <tr
                key={r.slug}
                className="clickable"
                onClick={() => onSelectDepartment(r.slug)}
              >
                <td>
                  <a
                    href={`/agencies/${r.slug}`}
                    className="ed-row-link"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectDepartment(r.slug);
                    }}
                  >
                    {r.agency}
                  </a>
                  {r.region && <div className="cell-secondary">{r.region}</div>}
                </td>
                <td>
                  <span className={sectorBadgeClass(r.sector)}>{r.sector}</span>
                </td>
                <td className="num">{fmtInt(r.officials)}</td>
                <td className="num">
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span className="mini-bar-bg">
                      <span
                        className="mini-bar-fill"
                        style={{
                          width: `${Math.max(2, (r.total / maxTotal) * 100)}%`,
                          background: '#0b4fd9',
                        }}
                      />
                    </span>
                    <span style={{ fontWeight: 700 }}>{fmtPhpCompact(r.total)}</span>
                  </div>
                </td>
                <td className="num">{fmtPhpCompact(r.avg)}</td>
                <td className="num">{fmtPhpCompact(r.maxPay)}</td>
                <td className="num">
                  {r.yoyPct === null ? (
                    '—'
                  ) : (
                    <span className={r.yoyPct >= 0 ? 'delta-up' : 'delta-down'}>
                      {fmtPct(r.yoyPct, true)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      <div className="pagination">
        <span>
          Showing {rows.length === 0 ? 0 : safePage * pageSize + 1}–{Math.min((safePage + 1) * pageSize, rows.length)} of{' '}
          {fmtInt(rows.length)} departments
        </span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn" disabled={safePage === 0} onClick={() => setPage(0)}>
            First
          </button>
          <button className="btn" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
            Prev
          </button>
          <span style={{ padding: '7px 8px', fontWeight: 600 }}>
            Page {safePage + 1} / {totalPages}
          </span>
          <button
            className="btn"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage(safePage + 1)}
          >
            Next
          </button>
          <button
            className="btn"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage(totalPages - 1)}
          >
            Last
          </button>
        </div>
      </div>
    </div>
  );
}
