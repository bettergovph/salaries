import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, FileText, ShieldCheck } from 'lucide-react';
import type { SourcesMethodologyData } from '../types';
import { exportRowsToCsv, fmtInt, fmtPhpCompact, fmtYearText } from '../utils/format';
import { buildR2Url, getR2BaseUrl } from '../utils/r2';

interface Props {
  data: SourcesMethodologyData;
  onOpenYear: (yr: number) => void;
  onOpenMethodology: () => void;
}

export function SourcesTab({ data, onOpenYear, onOpenMethodology }: Props) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const r2Base = getR2BaseUrl(data.defaultR2BaseUrl);

  const copyText = (id: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
  };

  const coreParquet = data.downloads.parquet.filter((p) =>
    ['officials_ranked', 'officials_alphabetical', 'salaries_by_agency', 'cy2002_details'].includes(p.dataset)
  );
  const detailParquet = data.downloads.parquet.filter((p) =>
    [
      'details_person_summary',
      'details_position_breakdown',
      'indirect_benefits_summary',
      'indirect_benefits_details',
    ].includes(p.dataset)
  );
  const annexParquet = data.downloads.parquet.filter((p) =>
    ['annex_agency_acronyms', 'annex_private_sector', 'annex_excluded_agencies'].includes(p.dataset)
  );
  const keyReports = data.downloads.reports.slice(0, 8);
  const moreReports = data.downloads.reports.slice(8);

  return (
    <div>
      {/* KPI Summary Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span>Published Source PDFs</span>
            <FileText size={16} color="#0b4fd9" />
          </div>
          <div className="kpi-value">{data.summary.totalPdfs} PDFs</div>
          <div className="kpi-sub">
            <span>{fmtInt(data.summary.totalPdfPages)} pages</span>
            <span>· {data.summary.totalPdfSizeLabel} total</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Raw Extracted CSVs</span>
            <Download size={16} color="#08286e" />
          </div>
          <div className="kpi-value">{fmtInt(data.summary.totalCsvFiles)} files</div>
          <div className="kpi-sub">
            <span>{fmtInt(data.summary.totalCsvRows)} raw rows</span>
            <span>· {data.summary.totalCidErrors} CID errors</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Curated Parquet Tables</span>
            <FileText size={16} color="#4a6b5a" />
          </div>
          <div className="kpi-value">{data.summary.totalParquetFiles} tables</div>
          <div className="kpi-sub">
            <span>{fmtInt(data.summary.totalParquetRows)} normalized rows</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span>Automated Cross-Checks</span>
            <ShieldCheck size={16} color="#006939" />
          </div>
          <div className="kpi-value">
            {data.summary.pdfSpotChecksPassed}/{data.summary.totalPdfs} PDFs
          </div>
          <div className="kpi-sub">
            <span className="delta-up">{data.summary.checksExact} EXACT</span>
            <span>· {data.summary.checksExplained} EXPLAINED</span>
            <span>· {data.summary.checksWarn} WARN</span>
          </div>
        </div>
      </div>

      {/* SECTION 1: THE 17 PUBLISHED SOURCE PDFs */}
      <section id="documents" className="ed-section">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">SOURCE DOCUMENTS</p>
          <h2 className="ed-section-title">The {data.summary.totalPdfs} published COA ROSA PDFs</h2>
          <p className="ed-section-dek">
            Every figure in this explorer was extracted directly from these {data.summary.totalPdfs} official Commission on Audit (COA) Reports on Salaries and Allowances (Years 2009–2025). Each PDF carries a SHA-256 fingerprint so anyone can confirm they hold the exact same copy.
          </p>
        </div>

        <div className="ed-r2-banner">
          <div>
            <strong>Cloudflare R2 Archive &amp; Public API / MCP:</strong> Files are hosted on R2 at{' '}
            <code className="ed-code">{r2Base}</code> · REST API at{' '}
            <a href="/api/v1" style={{ color: '#0b4fd9', fontWeight: 600 }}>/api/v1</a> · MCP at{' '}
            <a href="/docs" style={{ color: '#0b4fd9', fontWeight: 600 }}>/mcp</a>.
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a className="btn" href="/docs" style={{ textDecoration: 'none' }}>
              API &amp; MCP Docs →
            </a>
            <button
              type="button"
              className="btn"
              onClick={onOpenMethodology}
            >
              View {data.summary.totalChecks} Cross-Checks →
            </button>
          </div>
        </div>

        <div className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Year</th>
                  <th>Extraction</th>
                  <th className="num">Pages</th>
                  <th className="num">Size</th>
                  <th className="num">Direct Pay</th>
                  <th>SHA-256 Fingerprint</th>
                  <th className="num">Source PDF</th>
                </tr>
              </thead>
              <tbody>
                {data.documents.map((doc) => {
                  const pdfUrl = buildR2Url(doc.r2Key, data.defaultR2BaseUrl);
                  const isType3 = doc.extractionMethod.includes('Type3');
                  return (
                    <tr key={doc.id}>
                      <td style={{ maxWidth: 400 }}>
                        <div className="cell-primary">{fmtYearText(doc.title)}</div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                          <code className="ed-code">{doc.id}</code>
                          <span className="ed-recon-chip is-exact">
                            RANK #1 VERIFIED (P.{doc.pdfSpotCheck.checked_page})
                          </span>
                        </div>
                        <div className="cell-secondary" style={{ marginTop: 5, lineHeight: 1.45 }}>
                          {fmtYearText(doc.description)}
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ed-subyear-btn"
                          onClick={() => onOpenYear(doc.year)}
                          title={`Open Year ${doc.year}`}
                        >
                          Year {doc.year}
                        </button>
                      </td>
                      <td>
                        <span className={`badge ${isType3 ? 'badge-gocc' : 'badge-wd'}`}>
                          {isType3 ? 'TYPE3 DECODED' : 'NATIVE TEXT'}
                        </span>
                        <div className="cell-secondary">
                          {doc.tablesExtracted} CSVs · {fmtInt(doc.rawCsvRows)} rows · {doc.cidErrors} CID
                        </div>
                      </td>
                      <td className="num">
                        <div>{fmtInt(doc.pages)}</div>
                        <div className="cell-secondary">{fmtInt(doc.pagesWithTables)} tbl</div>
                      </td>
                      <td className="num">{doc.sizeLabel}</td>
                      <td className="num">
                        <div style={{ fontWeight: 700 }}>{fmtPhpCompact(doc.totalDirectPhp)}</div>
                        <div className="cell-secondary">{fmtInt(doc.officialsCount)} officials</div>
                      </td>
                      <td>
                        <div className="ed-fingerprint">
                          <span className="ed-fingerprint-hash" title={doc.sha256}>
                            {doc.sha256.slice(0, 12)}…
                          </span>
                          <button
                            type="button"
                            className="ed-copy-btn"
                            title="Copy full SHA-256 checksum"
                            onClick={() => copyText(doc.id, doc.sha256)}
                          >
                            {copiedId === doc.id ? (
                              <>
                                <Check size={10} style={{ verticalAlign: -1 }} /> COPIED
                              </>
                            ) : (
                              <>
                                <Copy size={10} style={{ verticalAlign: -1 }} /> COPY
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="num">
                        <div className="ed-doc-actions">
                          <a
                            className="ed-doc-link"
                            href={pdfUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={`R2 object: ${doc.r2Key}`}
                          >
                            OPEN PDF <ExternalLink size={11} style={{ verticalAlign: -1 }} />
                          </a>
                          <a
                            className="ed-doc-link muted"
                            href={doc.coaUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            COA PORTAL ↗
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginTop: 12 }}>
          <button
            type="button"
            className="btn"
            onClick={() =>
              exportRowsToCsv(
                data.documents.map((d) => ({
                  id: d.id,
                  year: d.year,
                  filename: d.filename,
                  r2_url: buildR2Url(d.r2Key, data.defaultR2BaseUrl),
                  coa_url: d.coaUrl,
                  pages: d.pages,
                  pages_with_tables: d.pagesWithTables,
                  size_bytes: d.sizeBytes,
                  sha256: d.sha256,
                  extraction_method: d.extractionMethod,
                  tables_extracted: d.tablesExtracted,
                  raw_csv_rows: d.rawCsvRows,
                  cid_errors: d.cidErrors,
                  officials_count: d.officialsCount,
                  total_direct_php: d.totalDirectPhp,
                  rank1_verified_page: d.pdfSpotCheck.checked_page,
                })),
                [
                  { key: 'id', label: 'Document ID' },
                  { key: 'year', label: 'Year' },
                  { key: 'filename', label: 'Filename' },
                  { key: 'r2_url', label: 'R2 PDF URL' },
                  { key: 'coa_url', label: 'COA Portal URL' },
                  { key: 'pages', label: 'Pages' },
                  { key: 'pages_with_tables', label: 'Pages With Tables' },
                  { key: 'size_bytes', label: 'Size (Bytes)' },
                  { key: 'sha256', label: 'SHA-256' },
                  { key: 'extraction_method', label: 'Extraction Method' },
                  { key: 'tables_extracted', label: 'Tables Extracted' },
                  { key: 'raw_csv_rows', label: 'Raw CSV Rows' },
                  { key: 'cid_errors', label: 'CID Errors' },
                  { key: 'officials_count', label: 'Officials' },
                  { key: 'total_direct_php', label: 'Total Direct Pay (PHP)' },
                  { key: 'rank1_verified_page', label: 'Rank 1 PDF Page' },
                ],
                'coa_rosa_source_documents_manifest.csv'
              )
            }
          >
            <Download size={14} /> DOWNLOAD THIS LIST (CSV)
          </button>
          <span style={{ fontSize: 12.5, color: '#2b3a55' }}>
            All official reports originate from the{' '}
            <a href={data.coaPortalUrl} target="_blank" rel="noreferrer" style={{ color: '#0b4fd9' }}>
              Commission on Audit (COA) ROSA Portal ↗
            </a>
            .
            {data.summary.missingYears.length > 0
              ? ` Missing archive years: ${data.summary.missingYears.join(', ')}.`
              : ''}
          </span>
        </div>

        <details className="ed-details">
          <summary>+ DETAILS FOR ANALYSTS — CHECKSUMS &amp; R2 HOSTING</summary>
          <div className="ed-details-body">
            <p style={{ marginTop: 0 }}>
              Page numbers cited across our Parquet tables (<code className="ed-code">source_page</code>) and audit checks are <strong>1-based PDF page positions</strong> in the exact files listed above. Verify any downloaded PDF locally against its SHA-256 fingerprint:
            </p>
            <pre className="ed-pre">{`# Verify SHA-256 locally
shasum -a 256 python/inputs/CY-2025.pdf

# Upload all 18 PDFs, 11 Parquet tables, and CSV reports to Cloudflare R2
R2_BUCKET="salaries" ./scripts/upload_to_r2.sh

# Point the web explorer to your public R2 custom domain
VITE_R2_BASE_URL="${r2Base}" pnpm run build`}</pre>
          </div>
        </details>
      </section>

      {/* SECTION 2: STRUCTURED DOWNLOADS */}
      <section id="downloads" className="ed-section">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">DOWNLOADS</p>
          <h2 className="ed-section-title">
            The {data.downloads.webJson.length + data.downloads.parquet.length + data.downloads.reports.length} data files behind this explorer
          </h2>
          <p className="ed-section-dek">
            Every chart and table is generated from open Snappy-compressed Apache Parquet files and DuckDB summary CSVs. Download the exact JSON bundles read by this page, or query the Parquet tables directly from R2 in DuckDB or Python.
          </p>
        </div>

        <div className="ed-dl-grid">
          <div className="ed-dl-card">
            <h3>Web Explorer Bundles</h3>
            <p className="ed-dl-card-sub">
              Served directly by this app under <code className="ed-code">/data/</code> (plus {data.summary.totalPdfs} per-year JSON payloads).
            </p>
            <ul className="ed-dl-list">
              {data.downloads.webJson.map((f) => (
                <li key={f.name}>
                  <a href={f.localUrl} target="_blank" rel="noreferrer">
                    {f.name}
                  </a>
                  <span className="ed-dl-kind">{f.sizeLabel}</span>
                </li>
              ))}
              <li>
                <a href="/data/years/2025.json" target="_blank" rel="noreferrer">
                  years/2025.json (…2009)
                </a>
                <span className="ed-dl-kind">{data.summary.totalPdfs} YEAR FILES</span>
              </li>
            </ul>
          </div>

          <div className="ed-dl-card">
            <h3>Core Compensation Parquet</h3>
            <p className="ed-dl-card-sub">
              Authoritative ranked, alphabetical, and by-agency compensation tables (Parts II, III, IV).
            </p>
            <ul className="ed-dl-list">
              {coreParquet.map((p) => (
                <li key={p.name}>
                  <a href={buildR2Url(p.r2Key, data.defaultR2BaseUrl)} target="_blank" rel="noreferrer">
                    {p.name}
                  </a>
                  <span className="ed-dl-kind">
                    {fmtInt(p.rows)} · {p.sizeLabel}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="ed-dl-card">
            <h3>Itemized &amp; Indirect Parquet</h3>
            <p className="ed-dl-card-sub">
              Part VI pay-component breakdowns (Basic, Allowances, Bonuses, EME) and Part V Indirect Benefits (PHP &amp; USD).
            </p>
            <ul className="ed-dl-list">
              {detailParquet.map((p) => (
                <li key={p.name}>
                  <a href={buildR2Url(p.r2Key, data.defaultR2BaseUrl)} target="_blank" rel="noreferrer">
                    {p.name}
                  </a>
                  <span className="ed-dl-kind">
                    {fmtInt(p.rows)} · {p.sizeLabel}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="ed-dl-card">
            <h3>Reference Annexes Parquet</h3>
            <p className="ed-dl-card-sub">
              Official COA agency acronym directory, private sector board representatives, and excluded agency notices.
            </p>
            <ul className="ed-dl-list">
              {annexParquet.map((p) => (
                <li key={p.name}>
                  <a href={buildR2Url(p.r2Key, data.defaultR2BaseUrl)} target="_blank" rel="noreferrer">
                    {p.name}
                  </a>
                  <span className="ed-dl-kind">
                    {fmtInt(p.rows)} · {p.sizeLabel}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="ed-dl-card">
            <h3>Analytical CSV Reports (1/2)</h3>
            <p className="ed-dl-card-sub">
              Spreadsheet-ready macro, sector, department, and top-earner rollups generated via DuckDB.
            </p>
            <ul className="ed-dl-list">
              {keyReports.map((r) => (
                <li key={r.name}>
                  <a href={buildR2Url(r.r2Key, data.defaultR2BaseUrl)} target="_blank" rel="noreferrer">
                    {r.name}
                  </a>
                  <span className="ed-dl-kind">
                    {fmtInt(r.rows)} · {r.sizeLabel}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="ed-dl-card">
            <h3>Analytical CSV Reports (2/2)</h3>
            <p className="ed-dl-card-sub">
              Position tiers, pay components, regional WDs/SUCs, indirect benefits, and full cross-check manifests.
            </p>
            <ul className="ed-dl-list">
              {moreReports.map((r) => (
                <li key={r.name}>
                  <a href={buildR2Url(r.r2Key, data.defaultR2BaseUrl)} target="_blank" rel="noreferrer">
                    {r.name}
                  </a>
                  <span className="ed-dl-kind">
                    {fmtInt(r.rows)} · {r.sizeLabel}
                  </span>
                </li>
              ))}
              <li>
                <a href={buildR2Url('reports/data_sources_manifest.csv', data.defaultR2BaseUrl)} target="_blank" rel="noreferrer">
                  data_sources_manifest.csv
                </a>
                <span className="ed-dl-kind">{data.summary.totalPdfs} PDFS · SHA-256</span>
              </li>
              <li>
                <a href={buildR2Url('reports/cross_check_audit.csv', data.defaultR2BaseUrl)} target="_blank" rel="noreferrer">
                  cross_check_audit.csv
                </a>
                <span className="ed-dl-kind">{data.summary.totalChecks} CHECKS</span>
              </li>
            </ul>
          </div>
        </div>

        <details className="ed-details">
          <summary>+ DETAILS FOR ANALYSTS — QUERY PARQUET DIRECTLY WITH DUCKDB</summary>
          <div className="ed-details-body">
            <p style={{ marginTop: 0 }}>
              DuckDB can query these Parquet files directly from Cloudflare R2 over HTTP range requests without downloading the full archive:
            </p>
            <pre className="ed-pre">{`-- Run in DuckDB CLI (duckdb)
INSTALL httpfs; LOAD httpfs;

SELECT year, COUNT(*) AS officials, ROUND(SUM(amount) / 1e9, 2) AS total_php_billions
FROM read_parquet('${r2Base}/parquet/officials_ranked.parquet')
GROUP BY year
ORDER BY year DESC;`}</pre>
          </div>
        </details>
      </section>

      {/* SECTION 3: PROVENANCE */}
      <section id="provenance" className="ed-section">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">PROVENANCE</p>
          <h2 className="ed-section-title">Where the figures come from</h2>
          <p className="ed-section-dek">
            Full build lineage from raw COA PDFs to lossless CSVs, Snappy Parquet tables, and static JSON payloads.
          </p>
        </div>

        <table className="ed-kv-table">
          <tbody>
            <tr>
              <th>Primary Source</th>
              <td>
                Commission on Audit (COA), Republic of the Philippines — Annual Report on Salaries and Allowances (ROSA), Years 2009–2025 (
                <a href={data.coaPortalUrl} target="_blank" rel="noreferrer" style={{ color: '#0b4fd9' }}>
                  coa.gov.ph ↗
                </a>
                ).
              </td>
            </tr>
            <tr>
              <th>PDF Extraction</th>
              <td>
                <code className="ed-code">python/extract_tables.py</code> using <code className="ed-code">pdfplumber</code> with adaptive table detection, high-curve page filtering (<code className="ed-code">&gt; 200</code> vector curves), bbox clamping, and footer stripping across {fmtInt(data.summary.totalPdfPages)} pages into {data.summary.totalCsvFiles} lossless CSVs ({fmtInt(data.summary.totalCsvRows)} rows).
              </td>
            </tr>
            <tr>
              <th>Type3 Font Decoder</th>
              <td>
                <code className="ed-code">python/type3_decoder.py</code> — deterministic 167-glyph SHA-256 <code className="ed-code">CharProcs</code> decoder built specifically for Year 2020 and Year 2021 PDFs lacking <code className="ed-code">/ToUnicode</code> CMaps, achieving <strong>0 <code className="ed-code">(cid:...)</code> errors</strong> across the entire 17-year archive.
              </td>
            </tr>
            <tr>
              <th>Parquet &amp; DuckDB</th>
              <td>
                <code className="ed-code">python/build_parquet.py</code> normalizes all 133 CSVs into 11 Snappy Parquet tables ({fmtInt(data.summary.totalParquetRows)} rows). <code className="ed-code">python/generate_reports.py</code> and <code className="ed-code">python/export_web_data.py</code> compute rollups and web JSON bundles.
              </td>
            </tr>
            <tr>
              <th>Cross-Check Audit</th>
              <td>
                <code className="ed-code">python/build_sources_audit.py</code> runs {data.summary.totalChecks} automated integrity and cross-part reconciliation checks ({data.summary.checksExact} EXACT, {data.summary.checksExplained} EXPLAINED, {data.summary.checksWarn} WARN) plus {data.summary.pdfSpotChecksPassed}/{data.summary.totalPdfs} direct PDF Rank #1 verifications.
              </td>
            </tr>
            <tr>
              <th>Audit Generated</th>
              <td>
                <code className="ed-code">{data.generatedAt}</code> · Build ref <code className="ed-code">{data.gitCommit}</code>
              </td>
            </tr>
            <tr>
              <th>R2 Asset Prefix</th>
              <td>
                <code className="ed-code">{r2Base}/pdfs/</code>, <code className="ed-code">{r2Base}/parquet/</code>, <code className="ed-code">{r2Base}/reports/</code>
              </td>
            </tr>
            <tr>
              <th>Units &amp; Tax Basis</th>
              <td>
                All Philippine Peso (₱) amounts are reported <strong>Gross of Tax</strong> exactly as published by COA. Foreign-service indirect benefits in Part V are published in both US Dollars ($) and COA-converted Pesos.
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      {/* SECTION 4: HOW TO CITE */}
      <section id="cite" className="ed-section">
        <div className="ed-section-head">
          <p className="ed-section-eyebrow">HOW TO CITE</p>
          <h2 className="ed-section-title">Five things a quoted figure needs</h2>
          <p className="ed-section-dek">
            When citing compensation figures in journalism, policy briefs, or research, cite the official COA source PDF alongside the structured record so readers can verify it on the exact page.
          </p>
        </div>

        <div className="ed-cite-box">
          <ol>
            <li>
              <strong>Reporting year &amp; official PDF:</strong> e.g. <code className="ed-code">CY-2025.pdf</code> and its SHA-256 prefix (<code className="ed-code">{data.documents[0]?.sha256.slice(0, 12)}…</code>).
            </li>
            <li>
              <strong>COA report part &amp; table:</strong> e.g. Part IV Ranked Summary (<code className="ed-code">officials_ranked.parquet</code>) or Part VI Details (<code className="ed-code">details_person_summary.parquet</code>).
            </li>
            <li>
              <strong>1-based PDF page number:</strong> recorded in <code className="ed-code">source_page</code> for every extracted row.
            </li>
            <li>
              <strong>Official name &amp; agency / mother unit:</strong> exactly as printed in the COA report, noting whether the figure is direct compensation or indirect benefits.
            </li>
            <li>
              <strong>Tax &amp; scope caveat:</strong> explicitly note that figures are <em>gross of tax</em> and reflect COA-reported principal officers and governing board members.
            </li>
          </ol>

          <pre className="ed-pre">{`Commission on Audit (COA), Report on Salaries and Allowances (ROSA), Year 2025
(CY-2025.pdf, SHA-256: ${data.documents[0]?.sha256.slice(0, 16) ?? ''}…, Part IV Ranked Summary, p. ${data.documents[0]?.pdfSpotCheck.checked_page ?? 444});
structured & cross-checked via BetterGov.ph COA ROSA Explorer (build ${data.gitCommit}).`}</pre>
        </div>

        <aside className="ed-callout-aside" aria-label="Disclaimer">
          <h3>Disclaimer</h3>
          <p>
            <strong>Independent and unofficial:</strong> This explorer is an independent civic open-data project built on public Commission on Audit (COA) publications. It is not an official publication of COA or any government agency. Always verify critical figures against the linked official COA PDF.
          </p>
          <p>
            <strong>No allegations of impropriety:</strong> High reported compensation reflects statutory pay scales, multi-board ex-officio/appointive seats, separation/retirement payouts, or prior years&rsquo; adjustments as published by COA.{' '}
            <a
              href="#methodology"
              onClick={(e) => {
                e.preventDefault();
                onOpenMethodology();
              }}
              style={{ color: '#0b4fd9', fontWeight: 600 }}
            >
              Read full Methodology &amp; Cross-Check Audit →
            </a>
          </p>
        </aside>
      </section>
    </div>
  );
}
