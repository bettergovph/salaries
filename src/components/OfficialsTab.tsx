import { useDeferredValue, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Info, Search, Users } from 'lucide-react';
import type { OverviewData, PersonDirectoryRecord } from '../types';
import { exportRowsToCsv, fmtInt, fmtPhpCompact, sectorBadgeClass } from '../utils/format';
import { slugifyName } from '../utils/router';

interface Props {
  overview: OverviewData;
  people: PersonDirectoryRecord[] | null;
  loadingPeople: boolean;
  onOpenPerson: (slug: string) => void;
  onOpenPersonByName: (name: string) => void;
}

type DirectoryTab = 'all' | 'multiboard';
type SortKey = 'name' | 'yearsCount' | 'total' | 'avgAnnual' | 'peakAmount' | 'latestAmount';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function OfficialsTab({
  overview,
  people,
  loadingPeople,
  onOpenPerson,
  onOpenPersonByName,
}: Props) {
  const [tab, setTab] = useState<DirectoryTab>('all');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [letter, setLetter] = useState<string>('ALL');
  const [sector, setSector] = useState<string>('ALL');
  const [tier, setTier] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [hideZero, setHideZero] = useState<boolean>(false);
  const [sortKey, setSortKey] = useState<SortKey>('total');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [page, setPage] = useState<number>(0);
  const pageSize = 50;

  const yearsDesc = useMemo(() => overview.years.slice().reverse(), [overview]);

  const tiers = useMemo(() => {
    if (!people) return [];
    return Array.from(new Set(people.map((p) => p.tier).filter(Boolean))).sort();
  }, [people]);

  const filteredPeople = useMemo(() => {
    if (!people) return [];
    const tokens = deferredQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const yrNum = yearFilter === 'ALL' ? null : Number(yearFilter);

    const list = people.filter((p) => {
      if (letter !== 'ALL' && !p.name.toUpperCase().startsWith(letter)) return false;
      if (sector !== 'ALL' && p.sector !== sector) return false;
      if (tier !== 'ALL' && p.tier !== tier) return false;
      if (hideZero && p.total <= 0) return false;
      if (yrNum !== null && !p.history.some((h) => h.year === yrNum)) return false;
      if (tokens.length > 0) {
        for (const tok of tokens) {
          if (!p.searchKey.includes(tok)) return false;
        }
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name);
      } else {
        cmp = a[sortKey] - b[sortKey];
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [people, deferredQuery, letter, sector, tier, yearFilter, hideZero, sortKey, sortAsc]);

  const filteredMultiBoard = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const yrNum = yearFilter === 'ALL' ? null : Number(yearFilter);
    return overview.topMultiBoard.filter(
      (p) =>
        (yrNum === null ? true : p.year === yrNum) &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          (p.agencies ?? '').toLowerCase().includes(q) ||
          String(p.year).includes(q))
    );
  }, [overview, deferredQuery, yearFilter]);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(k);
      setSortAsc(k === 'name');
    }
    setPage(0);
  };

  const renderSortIcon = (k: SortKey) => {
    if (sortKey !== k) return null;
    return sortAsc ? (
      <ArrowUp size={12} style={{ marginLeft: 3 }} />
    ) : (
      <ArrowDown size={12} style={{ marginLeft: 3 }} />
    );
  };

  const activeCount = tab === 'all' ? filteredPeople.length : filteredMultiBoard.length;
  const totalPages = Math.max(1, Math.ceil(activeCount / pageSize));
  const safePage = Math.min(page, totalPages - 1);

  return (
    <div>
      {/* Scope Notice */}
      <div className="ed-scope-banner">
        <Info size={16} className="ed-scope-icon" />
        <div>
          <strong>Officials Directory Scope:</strong> This directory indexes all{' '}
          <strong>{people ? fmtInt(people.length) : '42,479'} individuals</strong> reported in COA&rsquo;s Report on Salaries and Allowances (2009–2025). COA ROSA covers{' '}
          <strong>mostly senior government officials, principal officers, executives, and governing board members</strong> — not rank-and-file civil servants.
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Users size={16} style={{ verticalAlign: -2, marginRight: 8, color: '#0b4fd9' }} />
              {tab === 'all'
                ? `Government Officials Directory (${fmtInt(filteredPeople.length)} of ${people ? fmtInt(people.length) : '…'} officials)`
                : `Multi-Board Officials (${fmtInt(filteredMultiBoard.length)} records)`}
            </h2>
            <p className="card-subtitle">
              {tab === 'all'
                ? 'Search every reported government official across all 17 years (2009–2025) by name, agency, acronym, or position — click any name for full history'
                : 'Officials holding 5 or more simultaneous agency or governing board appointments in a single year'}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="pill-group">
              <button
                type="button"
                className={`pill-btn ${tab === 'all' ? 'active' : ''}`}
                onClick={() => {
                  setTab('all');
                  setPage(0);
                }}
              >
                All Officials ({people ? fmtInt(people.length) : '42,479'})
              </button>
              <button
                type="button"
                className={`pill-btn ${tab === 'multiboard' ? 'active' : ''}`}
                onClick={() => {
                  setTab('multiboard');
                  setPage(0);
                }}
              >
                Multi-Board Holders
              </button>
            </div>

            {tab === 'all' && filteredPeople.length > 0 && (
              <button
                type="button"
                className="btn"
                onClick={() =>
                  exportRowsToCsv(
                    filteredPeople.slice(0, 5000).map((p) => ({
                      name: p.name,
                      sector: p.sector,
                      agency: p.agency,
                      position: p.position,
                      tier: p.tier,
                      firstYear: p.firstYear,
                      lastYear: p.lastYear,
                      yearsCount: p.yearsCount,
                      total: p.total,
                      avgAnnual: Number(p.avgAnnual.toFixed(2)),
                      peakAmount: p.peakAmount,
                      peakYear: p.peakYear,
                      latestAmount: p.latestAmount,
                    })),
                    [
                      { key: 'name', label: 'Official' },
                      { key: 'sector', label: 'Sector' },
                      { key: 'agency', label: 'Latest Agency' },
                      { key: 'position', label: 'Latest Position' },
                      { key: 'tier', label: 'Position Tier' },
                      { key: 'firstYear', label: 'First Year' },
                      { key: 'lastYear', label: 'Last Year' },
                      { key: 'yearsCount', label: 'Years Reported' },
                      { key: 'total', label: 'Cumulative Total (PHP)' },
                      { key: 'avgAnnual', label: 'Avg Annual (PHP)' },
                      { key: 'peakAmount', label: 'Peak Amount (PHP)' },
                      { key: 'peakYear', label: 'Peak Year' },
                      { key: 'latestAmount', label: 'Latest Year Pay (PHP)' },
                    ],
                    'coa_rosa_officials_directory.csv'
                  )
                }
              >
                <Download size={14} /> Export CSV
              </button>
            )}
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="toolbar">
          <div className="search-box">
            <Search size={15} />
            <input
              type="text"
              aria-label="Search all government officials"
              placeholder="Search all officials by name, agency, acronym (e.g. BSP, DFA, DOH, SC), or position..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
          </div>

          <select
            className="filter-select"
            aria-label="Filter by year"
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setPage(0);
            }}
          >
            <option value="ALL">All Years (2009–2025)</option>
            {yearsDesc.map((yr) => (
              <option key={yr} value={String(yr)}>
                Year {yr}
              </option>
            ))}
          </select>

          {tab === 'all' && (
            <>
              <select
                className="filter-select"
                aria-label="Filter by sector"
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
                <option value="Private Sector">Private Sector</option>
              </select>

              <select
                className="filter-select"
                aria-label="Filter by position tier"
                value={tier}
                onChange={(e) => {
                  setTier(e.target.value);
                  setPage(0);
                }}
              >
                <option value="ALL">All Position Tiers</option>
                {tiers.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  color: '#2b3a55',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={hideZero}
                  onChange={(e) => {
                    setHideZero(e.target.checked);
                    setPage(0);
                  }}
                />
                Hide ₱0.00
              </label>
            </>
          )}
        </div>

        {/* Alphabetical Directory Index Bar */}
        {tab === 'all' && (
          <div className="ed-alpha-bar" role="group" aria-label="Filter officials by surname initial">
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
        )}

        {/* Directory Table */}
        {tab === 'all' ? (
          loadingPeople || !people ? (
            <div className="loading-screen" style={{ minHeight: 280 }}>
              <div className="spinner" />
              <span>Loading all 42,479 government officials...</span>
            </div>
          ) : filteredPeople.length === 0 ? (
            <div className="card-body">
              <p style={{ margin: 0, color: '#2b3a55' }}>
                No officials matched your current search and filters. Try broadening your query or resetting filters.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="sortable" onClick={() => toggleSort('name')}>
                      Official &amp; Latest Position {renderSortIcon('name')}
                    </th>
                    <th>Agency / Sector</th>
                    <th className="num sortable" onClick={() => toggleSort('yearsCount')}>
                      Years {renderSortIcon('yearsCount')}
                    </th>
                    <th className="num sortable" onClick={() => toggleSort('latestAmount')}>
                      Latest Pay {renderSortIcon('latestAmount')}
                    </th>
                    <th className="num sortable" onClick={() => toggleSort('peakAmount')}>
                      Peak Year {renderSortIcon('peakAmount')}
                    </th>
                    <th className="num sortable" onClick={() => toggleSort('avgAnnual')}>
                      Avg / Year {renderSortIcon('avgAnnual')}
                    </th>
                    <th className="num sortable" onClick={() => toggleSort('total')}>
                      Cumulative Total {renderSortIcon('total')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPeople
                    .slice(safePage * pageSize, (safePage + 1) * pageSize)
                    .map((p) => (
                      <tr
                        key={p.slug}
                        className="clickable"
                        onClick={() => onOpenPerson(p.slug)}
                      >
                        <td>
                          <a
                            href={`/people/${p.slug}`}
                            className="ed-row-link"
                            onClick={(e) => {
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                              e.preventDefault();
                              e.stopPropagation();
                              onOpenPerson(p.slug);
                            }}
                          >
                            {p.name}
                          </a>
                          <div className="cell-secondary">{p.position || p.tier}</div>
                        </td>
                        <td>
                          <div className="cell-primary" style={{ fontSize: 12.5 }}>
                            {p.agency || '—'}
                          </div>
                          <div className="cell-secondary" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span className={sectorBadgeClass(p.sector)}>{p.sector}</span>
                            {p.agencies.length > 1 && (
                              <span>+{p.agencies.length - 1} other {p.agencies.length - 1 === 1 ? 'agency' : 'agencies'}</span>
                            )}
                          </div>
                        </td>
                        <td className="num">
                          <div style={{ fontWeight: 600 }}>{p.yearsCount}</div>
                          <div className="cell-secondary">
                            {p.firstYear === p.lastYear ? p.lastYear : `${p.firstYear}–${p.lastYear}`}
                          </div>
                        </td>
                        <td className="num">
                          <div>{fmtPhpCompact(p.latestAmount)}</div>
                          <div className="cell-secondary">Year {p.lastYear}</div>
                        </td>
                        <td className="num">
                          <div>{fmtPhpCompact(p.peakAmount)}</div>
                          <div className="cell-secondary">Year {p.peakYear}</div>
                        </td>
                        <td className="num">{fmtPhpCompact(p.avgAnnual)}</td>
                        <td className="num" style={{ fontWeight: 700 }}>
                          {fmtPhpCompact(p.total)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Year</th>
                  <th>Official</th>
                  <th className="num">Simultaneous Roles</th>
                  <th className="num">Agencies</th>
                  <th className="num">Paid Roles</th>
                  <th className="num">Combined Pay</th>
                  <th>Boards / Agencies</th>
                </tr>
              </thead>
              <tbody>
                {filteredMultiBoard
                  .slice(safePage * pageSize, (safePage + 1) * pageSize)
                  .map((p, idx) => (
                    <tr
                      key={`${p.year}-${p.name}-${idx}`}
                      className="clickable"
                      onClick={() => onOpenPersonByName(p.name)}
                    >
                      <td className="mono">Year {p.year}</td>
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
                      </td>
                      <td className="num" style={{ fontWeight: 700, color: '#0b4fd9' }}>
                        {p.roles}
                      </td>
                      <td className="num">{p.agencyCount}</td>
                      <td className="num">{p.paidRoles}</td>
                      <td className="num" style={{ fontWeight: 700 }}>
                        {fmtPhpCompact(p.total)}
                      </td>
                      <td style={{ fontSize: 12, color: '#2b3a55', maxWidth: 320 }}>
                        {(p.agencies || '').slice(0, 110)}
                        {(p.agencies || '').length > 110 ? '…' : ''}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pagination">
          <span>
            Showing {activeCount === 0 ? 0 : safePage * pageSize + 1}–
            {Math.min((safePage + 1) * pageSize, activeCount)} of {fmtInt(activeCount)} officials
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
    </div>
  );
}
