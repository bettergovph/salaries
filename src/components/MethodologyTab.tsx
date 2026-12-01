import { useMemo, useState } from 'react';
import { ArrowLeft, Download, ExternalLink, ShieldCheck } from 'lucide-react';
import type { SourcesMethodologyData } from '../types';
import { exportRowsToCsv, fmtInt, fmtPhpExact, fmtYearText } from '../utils/format';

interface Props {
  data: SourcesMethodologyData;
  onOpenSources: () => void;
  onOpenOverview: () => void;
  onOpenYear: (yr: number) => void;
}

export function MethodologyTab({ data, onOpenSources, onOpenOverview, onOpenYear }: Props) {
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');

  const categories = useMemo(
    () => Array.from(new Set(data.checks.map((c) => c.category))),
    [data]
  );

  const years = useMemo(
    () => Array.from(new Set(data.checks.map((c) => c.year))).sort((a, b) => b - a),
    [data]
  );

  const filteredChecks = useMemo(() => {
    return data.checks.filter((c) => {
      if (catFilter !== 'ALL' && c.category !== catFilter) return false;
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (yearFilter !== 'ALL' && String(c.year) !== yearFilter) return false;
      return true;
    });
  }, [data.checks, catFilter, statusFilter, yearFilter]);

  const formatCheckValue = (v: number | string) => {
    if (typeof v === 'number') return fmtPhpExact(v);
    return v;
  };

  return (
    <div>
      {/* In-Page Editorial Jump Bar (matching budget.bettergov.ph/hgab/2027/methodology) */}
      <nav className="ed-anchor-bar" aria-label="Methodology sections">
        <a className="ed-anchor-pill" href="#meth-documents">Documents &amp; coverage</a>
        <a className="ed-anchor-pill" href="#meth-extraction">Reading the pages</a>
        <a className="ed-anchor-pill" href="#meth-normalization">Normalization &amp; schema</a>
        <a className="ed-anchor-pill" href="#meth-reconciliation">
          Cross-checks ({data.summary.totalChecks})
        </a>
        <a className="ed-anchor-pill" href="#meth-limits">Limits &amp; known anomalies</a>
        <a className="ed-anchor-pill" href="#meth-disclaimer">Disclaimers</a>
      </nav>

      {/* SECTION 1: DOCUMENTS AND COVERAGE */}
      <section id="meth-documents" className="ed-section ed-prose">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">DOCUMENTS AND COVERAGE</p>
          <h2 className="ed-section-title">What is included in this 17-year dataset (2009–2025)</h2>
          <p className="ed-section-dek">
            Every figure in this explorer comes from the Commission on Audit&rsquo;s annual Report on Salaries and Allowances (ROSA), which publishes compensation received by principal officers and governing board members across Philippine national agencies, GOCCs, water districts, and state universities.
          </p>
        </div>

        <table className="ed-kv-table">
          <tbody>
            <tr>
              <th>Reports Covered</th>
              <td>
                <strong>{data.summary.totalPdfs} published annual PDFs:</strong> Year 2009 through Year 2025 ({fmtInt(data.summary.totalPdfPages)} pages, {data.summary.totalPdfSizeLabel}).
              </td>
            </tr>
            <tr>
              <th>COA Report Parts</th>
              <td>
                Part II (List by Agency &amp; Sector), Part III (Alphabetical Summary), Part IV (Ranked Highest-to-Lowest), Part V-A &amp; V-B (Indirect Benefits, 2015–2025), Part VI (Itemized Details of Salaries &amp; Allowances), plus Annexes (Acronyms, Private Sector Representatives, Excluded Agencies).
              </td>
            </tr>
            <tr>
              <th>Each Row</th>
              <td>
                One official-year record in Parts III/IV/VI (<code className="ed-code">140,899</code> total official-year records), or one agency-role appointment in Part II (<code className="ed-code">162,932</code> agency-role rows). Every row retains its exact 1-based <code className="ed-code">source_page</code>.
              </td>
            </tr>
            <tr>
              <th>Units &amp; Tax Basis</th>
              <td>
                All direct compensation figures are reported in Philippine Pesos (₱), <strong>Gross of Tax</strong>, exactly as published by COA. Indirect Benefits (Part V) include both Peso Provident Fund contributions and US Dollar foreign-service allowances converted by COA into Pesos.
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      {/* SECTION 2: READING THE PAGES */}
      <section id="meth-extraction" className="ed-section ed-prose">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">READING THE PAGES</p>
          <h2 className="ed-section-title">How tables were extracted off the PDF pages</h2>
          <p className="ed-section-dek">
            COA ROSA PDFs span 22 years of evolving publishing software and inconsistent table layouts. Rather than forcing one brittle parser across all years, each PDF is extracted losslessly into its own schema-preserved CSV directory before normalization.
          </p>
        </div>

        <ul>
          <li>
            <strong>Native PDF text extraction (15 of 17 PDFs):</strong> Years 2009–2019 and Years 2022–2025 embed clean native text layers extracted via <code className="ed-code">pdfplumber</code> (<code className="ed-code">python/extract_tables.py</code>) using header-box, full-grid, and borderless annex table detectors.
          </li>
          <li>
            <strong>Custom Type3 font decoder for Year 2020 &amp; Year 2021:</strong> Those two editions embed Type3 fonts without <code className="ed-code">/ToUnicode</code> CMaps, causing standard PDF readers to emit garbled <code className="ed-code">(cid:N)</code> tokens. <code className="ed-code">python/type3_decoder.py</code> hashes every glyph&rsquo;s vector <code className="ed-code">CharProcs</code> stream into a deterministic 167-glyph SHA-256 lookup table, yielding <strong>0 <code className="ed-code">(cid:...)</code> cells across all {fmtInt(data.summary.totalCsvRows)} extracted CSV rows</strong>.
          </li>
          <li>
            <strong>High-curve page protection:</strong> Pages containing decorative charts or vector graphics (<code className="ed-code">&gt; 200</code> PDF curves, e.g., Year 2015 p. 6 with 3,322 curves) filter out curve primitives before grid detection to prevent parser stalls.
          </li>
          <li>
            <strong>Boundary clamping &amp; footer noise stripping:</strong> Page crop bounding boxes are clamped to <code className="ed-code">page.bbox</code>, and recurring COA generation footers (<code className="ed-code">ROSAS-WEB-*</code> timestamps, page numbers, and Annex footnotes) are stripped before numeric parsing.
          </li>
          <li>
            <strong>Every row keeps its source page:</strong> All 133 per-year CSVs and all 11 Parquet tables preserve the exact 1-based <code className="ed-code">source_page</code> in the originating PDF for direct human audit.
          </li>
        </ul>
      </section>

      {/* SECTION 3: NORMALIZATION & SCHEMA */}
      <section id="meth-normalization" className="ed-section ed-prose">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">NORMALIZATION AND SCHEMA</p>
          <h2 className="ed-section-title">How sectors, positions, pay components, and people are structured</h2>
          <p className="ed-section-dek">
            All normalization is deterministic and additive inside <code className="ed-code">python/build_parquet.py</code> — original raw CSVs remain untouched under <code className="ed-code">python/output_csv/</code>.
          </p>
        </div>

        <ul>
          <li>
            <strong>Government sector classification:</strong> Sector labels (<strong>NGAs</strong>, <strong>GOCCs</strong>, <strong>Water Districts</strong>, <strong>SUCs</strong>) are assigned strictly from COA&rsquo;s exact all-caps section headings in Part II and Annexes, preventing false substring matches (e.g., local Water Districts or DILG units).
          </li>
          <li>
            <strong>Position tier taxonomy:</strong> Raw position titles are mapped into standardized executive and board tiers (Cabinet/Department Heads, Undersecretaries/Assistant Secretaries, GOCC CEOs/Presidents, Board Chairs &amp; Members, Judicial/Constitutional Officers, University Presidents, Water District General Managers, etc.) while preserving the verbatim <code className="ed-code">position</code> text.
          </li>
          <li>
            <strong>Longitudinal person linkage:</strong> Multi-year cumulative totals (2009–2025) link records across years via COA-published Tax Identification Numbers (TIN) where present and normalized uppercase names (<code className="ed-code">LAST, FIRST MIDDLE</code>).
          </li>
          <li>
            <strong>Direct compensation identity:</strong> For every Year 2009–2025 Part VI detail block, direct compensation reconciles across COA&rsquo;s standard component columns:
          </li>
        </ul>

        <div className="ed-formula-box">
          Basic Salary + PERA / Honoraria + Allowances + Bonuses &amp; Incentives + Others + Prior Years&rsquo; Adj. + Discretionary &amp; EME + CIF = Total Direct Compensation (Gross of Tax)
        </div>

        <p>
          In Year 2009, COA published six granular allowance sub-columns (Per Diem, Honorarium, RATA, Amelioration, Clothing, Medical); <code className="ed-code">build_parquet.py</code> preserves all six in dedicated <code className="ed-code">*_2009</code> columns while also rolling their exact sum (<code className="ed-code">₱554.37M</code>) into the unified <code className="ed-code">allowances</code> column for cross-year time-series charts.
        </p>
      </section>

      {/* SECTION 4: FULL-WIDTH BREAKOUT — 106 AUTOMATED CROSS-CHECKS */}
      <section id="meth-reconciliation" className="ed-section">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">CROSS-CHECKS AND RECONCILIATION</p>
          <h2 className="ed-section-title">
            {data.summary.totalChecks} automated checks across PDFs, CSVs, Parquet, and Web JSON
          </h2>
          <p className="ed-section-dek">
            Every calendar year is cross-checked end-to-end: source PDF page counts and verbatim Rank #1 text spot-checks, raw CSV CID scans, cross-part reconciliation (Part II By-Agency vs Part III Alphabetical vs Part IV Ranked vs Part VI Details vs Part V Indirect Benefits), component sum checks, and Web JSON export totals.
          </p>
        </div>

        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-header">
              <span>Total Audit Checks</span>
              <ShieldCheck size={16} color="#0b4fd9" />
            </div>
            <div className="kpi-value">{data.summary.totalChecks}</div>
            <div className="kpi-sub">
              <span>Across all {data.summary.totalPdfs} calendar years</span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-header">
              <span>Exact Matches</span>
              <span className="ed-recon-chip is-exact">EXACT</span>
            </div>
            <div className="kpi-value" style={{ color: '#006939' }}>
              {data.summary.checksExact}
            </div>
            <div className="kpi-sub">
              <span>Zero-peso / zero-row variance</span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-header">
              <span>Explained Source Variances</span>
              <span className="ed-recon-chip is-explained">EXPLAINED</span>
            </div>
            <div className="kpi-value" style={{ color: '#08286e' }}>
              {data.summary.checksExplained}
            </div>
            <div className="kpi-sub">
              <span>Documented COA PDF differences</span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-header">
              <span>Direct PDF Spot-Checks</span>
              <span className="ed-recon-chip is-exact">
                {data.summary.pdfSpotChecksPassed} / {data.summary.totalPdfs}
              </span>
            </div>
            <div className="kpi-value">
              {data.summary.pdfSpotChecksPassed}/{data.summary.totalPdfs}
            </div>
            <div className="kpi-sub">
              <span>Rank #1 name &amp; ₱ verified on PDF page</span>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Reconciliation Ledger ({filteredChecks.length} of {data.summary.totalChecks} checks)</h3>
              <p className="card-subtitle">
                Filter by audit category, status, or year — click any year badge to inspect that year&rsquo;s report
              </p>
            </div>
            <button
              type="button"
              className="btn"
              onClick={() =>
                exportRowsToCsv(
                  filteredChecks,
                  [
                    { key: 'year', label: 'Year' },
                    { key: 'category', label: 'Category' },
                    { key: 'check', label: 'Check' },
                    { key: 'leftLabel', label: 'Left Source' },
                    { key: 'leftValue', label: 'Left Value' },
                    { key: 'rightLabel', label: 'Right Source' },
                    { key: 'rightValue', label: 'Right Value' },
                    { key: 'diffText', label: 'Difference' },
                    { key: 'status', label: 'Status' },
                    { key: 'note', label: 'Note' },
                  ],
                  'coa_rosa_cross_check_audit.csv'
                )
              }
            >
              <Download size={14} /> Export Audit CSV
            </button>
          </div>

          <div className="toolbar">
            <select
              className="filter-select"
              aria-label="Filter by check category"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
            >
              <option value="ALL">All Categories ({data.summary.totalChecks})</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              className="filter-select"
              aria-label="Filter by check status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="EXACT">EXACT ({data.summary.checksExact})</option>
              <option value="EXPLAINED">EXPLAINED ({data.summary.checksExplained})</option>
              {data.summary.checksWarn > 0 && (
                <option value="WARN">WARN ({data.summary.checksWarn})</option>
              )}
            </select>

            <select
              className="filter-select"
              aria-label="Filter by year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
            >
              <option value="ALL">All 17 Years</option>
              {years.map((yr) => (
                <option key={yr} value={String(yr)}>
                  Year {yr}
                </option>
              ))}
            </select>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Year</th>
                  <th>Category</th>
                  <th>Check</th>
                  <th className="num">Primary Figure</th>
                  <th className="num">Cross-Check Figure</th>
                  <th className="num">Difference</th>
                  <th>Status</th>
                  <th>Audit Note</th>
                </tr>
              </thead>
              <tbody>
                {filteredChecks.map((c, idx) => (
                  <tr key={`${c.year}-${c.category}-${idx}`}>
                    <td>
                      <button
                        type="button"
                        className="ed-subyear-btn"
                        onClick={() => onOpenYear(c.year)}
                      >
                        Year {c.year}
                      </button>
                    </td>
                    <td>
                      <span className="badge badge-other">{c.category}</span>
                    </td>
                    <td style={{ minWidth: 220 }}>
                      <div className="cell-primary" style={{ fontSize: 13 }}>
                        {fmtYearText(c.check)}
                      </div>
                      <div className="cell-secondary">
                        {fmtYearText(c.leftLabel)} vs. {fmtYearText(c.rightLabel)}
                      </div>
                    </td>
                    <td className="num">{formatCheckValue(c.leftValue)}</td>
                    <td className="num">{formatCheckValue(c.rightValue)}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {c.diffText}
                    </td>
                    <td>
                      <span
                        className={`ed-recon-chip ${
                          c.status === 'EXACT'
                            ? 'is-exact'
                            : c.status === 'EXPLAINED'
                              ? 'is-explained'
                              : 'is-warn'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: '#2b3a55', maxWidth: 340, lineHeight: 1.45 }}>
                      {fmtYearText(c.note)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* SECTION 5: LIMITS & KNOWN ANOMALIES */}
      <section id="meth-limits" className="ed-section ed-prose">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">LIMITS AND KNOWN ANOMALIES</p>
          <h2 className="ed-section-title">Where the numbers require careful reading</h2>
          <p className="ed-section-dek">
            Cross-checking 18 years of official COA PDFs surfaced several structural quirks in the published reports themselves. We preserve the published figures verbatim and document each anomaly below.
          </p>
        </div>

        <ul>
          <li>
            <strong>Year 2022 &amp; Year 2023 Part V-B Indirect Benefits Details column omission (COA source PDF):</strong> In both Year 2022 and Year 2023, COA&rsquo;s printed Part V-B table used the heading <code className="ed-code">OVERSEAS ALLOWANCE (PESO)</code> instead of <code className="ed-code">OVERSEAS ALLOWANCE (US DOLLAR)</code>, omitting roughly ₱349M–₱372M (~36%) of USD overseas allowances from Part V-B while keeping them intact in Part V-A Indirect Summary (COA restored the USD column in Year 2024, where Part V-A and Part V-B match to the exact centavo). Accordingly, this explorer uses <strong>Part V-A Indirect Summary</strong> as the authoritative source for annual and agency Indirect Benefits totals.
          </li>
          <li>
            <strong>Year 2009 &amp; Year 2011 pre-ROSAS-WEB cross-part variances:</strong> Before COA automated report generation via its <code className="ed-code">ROSAS-WEB</code> platform in Year 2012, minor variances existed inside COA&rsquo;s own PDFs between Part II, Part IV, and Part VI (0.20%–4.81%). From Year 2012 through Year 2025, Part II, Part III, Part IV, and Part VI reconcile to within 0.00%–0.02%.
          </li>
          <li>
            <strong>Year 2010 &amp; Year 2012 Confidential &amp; Intelligence Fund (CIF) column and Year 2010 outlier (₱287.46M):</strong> Only the Year 2010 and Year 2012 COA ROSA Part VI Details tables include a dedicated <code className="ed-code">CONFIDENTIAL/ INTELLEGENCE FUND</code> column (totalling ₱420.68M across 36 officials in Year 2010 and ₱2.52M across 9 officials in Year 2012). The highest single-year record in the archive (₱287,457,717.27 in Year 2010, page 582 of <code className="ed-code">CY-2010.pdf</code>) reflects ₱283,254,410.30 recorded under that column alongside ₱4,203,306.97 in regular direct pay and EME. We preserve COA&rsquo;s published figures verbatim and display CIF explicitly in the itemized breakdown.
          </li>
          <li>
            <strong>Year 2002 structure:</strong> Year 2002 publishes Ranked Totals and Itemized Details only (no Part II by-agency grouping), so agency-level aggregations span Years 2009–2025.
          </li>
          <li>
            <strong>Unique officials vs. agency-role records:</strong> Officials sitting on multiple governing boards appear once per agency in Part II (role records = <code className="ed-code">162,932</code>) and once as a consolidated person in Part IV Ranked (official-year records = <code className="ed-code">140,899</code>). Zero-pay (<code className="ed-code">₱0.00</code>) records reflect non-compensated or ex-officio board seats reported by COA.
          </li>
        </ul>
      </section>

      {/* SECTION 6: DISCLAIMERS */}
      <section id="meth-disclaimer" className="ed-section ed-prose">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">DISCLAIMERS</p>
          <h2 className="ed-section-title">Read before quoting any figure from this portal</h2>
        </div>

        <aside className="ed-callout-aside">
          <h3>Editorial &amp; Verification Notice</h3>
          <p>
            <strong>Independent civic project:</strong> This explorer is maintained as an independent open-data resource by BetterGov.ph. It is not affiliated with or endorsed by the Commission on Audit (COA).
          </p>
          <p>
            <strong>Reconciliation is not a legal audit:</strong> Automated checks confirm faithful extraction from COA&rsquo;s published PDFs into Parquet and Web JSON. Where COA itself issued errata or later amendments outside these 18 PDFs, the official COA publication governs.
          </p>
          <p>
            <strong>No allegations:</strong> Inclusion of any official, agency, EME expenditure, or multi-board appointment does not imply irregularity. Users should inspect the itemized Part VI breakdown and the linked source PDF page before drawing conclusions.
          </p>
        </aside>

        <div
          style={{
            marginTop: 28,
            paddingTop: 18,
            borderTop: '1px solid #dbe3ef',
            display: 'flex',
            gap: 14,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <button type="button" className="btn" onClick={onOpenOverview}>
            <ArrowLeft size={14} /> Global Overview (2009–2025)
          </button>
          <button type="button" className="btn btn-primary" onClick={onOpenSources}>
            Data Sources &amp; PDF Downloads <ExternalLink size={14} />
          </button>
        </div>
      </section>
    </div>
  );
}
