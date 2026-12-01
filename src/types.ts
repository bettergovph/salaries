export type SelectedYear = 'ALL' | number;

export interface YearSummary {
  year: number;
  officials: number;
  agencies: number | null;
  roleRecords: number | null;
  total: number;
  mean: number;
  median: number;
  p90: number;
  max: number;
  topEarner: string;
  topEarnerUnit: string | null;
  zeroPay: number;
  basic: number | null;
  pera: number | null;
  allowances: number | null;
  bonuses: number | null;
  others: number | null;
  priorAdj: number | null;
  eme: number | null;
  cif: number | null;
  ibRecipients: number | null;
  ibTotal: number | null;
}

export interface SectorSummary {
  sector: string;
  agencies: number;
  records: number;
  uniqueOfficials: number;
  total: number;
  mean: number;
  median: number;
  p90: number;
  max: number;
  zeroPay: number;
}

export interface SectorYearly {
  year: number;
  sector: string;
  agencies: number;
  records: number;
  total: number;
  mean: number;
  median: number;
}

export interface TierYearly {
  year: number;
  tier: string;
  roles: number;
  paidRoles: number;
  total: number;
  avgPaid: number | null;
  median: number;
  max: number;
}

export interface RegionSummary {
  region: string;
  sector: string;
  agencies: number;
  records: number;
  totalAll: number;
  totalLatest: number;
  avgLatest: number | null;
  medianLatest: number | null;
}

export interface CumulativePerson {
  name: string;
  years: number;
  firstYear: number;
  lastYear: number;
  total: number;
  avgAnnual: number;
  peakAmount: number;
  peakYear: number;
  basic: number;
  bonuses: number;
  eme: number;
  agencyCount: number | null;
  agencies: string | null;
}

export interface MultiBoardPerson {
  year: number;
  name: string;
  roles: number;
  agencyCount: number;
  paidRoles: number;
  total: number;
  agencies: string | null;
}

export interface AgencyEmeRecord {
  sector: string;
  acronym: string;
  agency: string;
  roles: number;
  basic: number;
  allowances: number;
  bonuses: number;
  eme: number;
  total: number;
}

export interface IndirectAgencyYearly {
  year: number;
  unit: string;
  agency: string;
  sector: string;
  recipients: number;
  peso: number;
  usd: number;
  convertedPhp: number;
  totalPhp: number;
}

export interface IndirectRecipient {
  rank: number | null;
  name: string;
  unit: string;
  agency: string;
  providentPhp: number;
  overseasUsd: number;
  postUsd: number;
  quartersUsd: number;
  subsistenceUsd: number;
  totalPeso: number;
  totalUsd: number;
  grandTotalPhp: number;
}

export interface PrivateSectorYearly {
  year: number;
  appointments: number;
  uniqueIndividuals: number;
  distinctBoards: number;
}

export interface OverviewData {
  years: number[];
  latestYear: number;
  byYear: YearSummary[];
  bySector: SectorSummary[];
  bySectorYearly: SectorYearly[];
  byTierYearly: TierYearly[];
  byRegion: RegionSummary[];
  topCumulative: CumulativePerson[];
  topMultiBoard: MultiBoardPerson[];
  topEmeLatest: AgencyEmeRecord[];
  indirectByAgencyYearly: IndirectAgencyYearly[];
  indirectTopLatest: IndirectRecipient[];
  privateSectorYearly: PrivateSectorYearly[];
}

export interface DepartmentRecord {
  slug: string;
  sector: string;
  region: string;
  agency: string;
  yearsReported: number;
  firstYear: number;
  lastYear: number;
  totalRecords: number;
  totalAll: number;
  avgAll: number;
  medianAll: number;
  maxPay: number;
  topEarnerAll: string;
  officialsLatest: number | null;
  payoutLatest: number | null;
  avgLatest: number | null;
  yoyPct: number | null;
  // [year, officials, total, avg]
  series: [number, number, number, number][];
}

export interface PersonYearEntry {
  year: number;
  amount: number;
  rank: number | null;
  posCount: number;
}

export interface PersonDirectoryRecord {
  slug: string;
  name: string;
  firstYear: number;
  lastYear: number;
  yearsCount: number;
  total: number;
  avgAnnual: number;
  peakAmount: number;
  peakYear: number;
  latestAmount: number;
  sector: string;
  agency: string;
  tier: string;
  position: string;
  agencies: string[];
  agenciesText: string;
  searchKey: string;
  history: PersonYearEntry[];
}

export interface OfficialRecord {
  rank: number | null;
  name: string;
  unit: string;
  agency: string;
  sector: string;
  position: string;
  tier: string;
  posCount: number;
  total: number;
  basic: number | null;
  pera: number | null;
  allowances: number | null;
  bonuses: number | null;
  others: number | null;
  priorAdj: number | null;
  eme: number | null;
  ibPeso: number | null;
  ibUsd: number | null;
  cif: number | null;
}

export interface AgencyRow {
  sector: string;
  region: string;
  agency: string;
  name: string;
  position: string;
  tier: string;
  amount: number;
}

export interface YearDataset {
  year: number;
  officials: OfficialRecord[];
  agencyRows: AgencyRow[];
}

export interface PdfSpotCheck {
  actual_pages: number;
  checked_page: number;
  rank1_name: string;
  rank1_amount: number;
  surname_found: boolean;
  amount_found: boolean;
  verified: boolean;
}

export interface SourceDocument {
  id: string;
  year: number;
  filename: string;
  title: string;
  description: string;
  r2Key: string;
  coaUrl: string;
  pages: number;
  pagesWithTables: number;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
  extractionMethod: string;
  tablesExtracted: number;
  rawCsvRows: number;
  cidErrors: number;
  extractionErrors: number;
  sections: string[];
  officialsCount: number;
  totalDirectPhp: number;
  pdfSpotCheck: PdfSpotCheck;
}

export interface AuditCheck {
  year: number;
  category: string;
  check: string;
  leftLabel: string;
  leftValue: number | string;
  rightLabel: string;
  rightValue: number | string;
  diffPhp: number | null;
  diffText: string;
  status: 'EXACT' | 'EXPLAINED' | 'WARN';
  note: string;
}

export interface ParquetDownload {
  name: string;
  dataset: string;
  r2Key: string;
  rows: number;
  columns: number;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
  years: string;
}

export interface ReportDownload {
  name: string;
  r2Key: string;
  rows: number;
  sizeBytes: number;
  sizeLabel: string;
}

export interface WebJsonDownload {
  name: string;
  localUrl: string;
  kind: string;
  sizeLabel: string;
}

export interface SourcesMethodologyData {
  generatedAt: string;
  gitCommit: string;
  defaultR2BaseUrl: string;
  coaPortalUrl: string;
  summary: {
    totalPdfs: number;
    yearsCovered: number[];
    missingYears: number[];
    totalPdfPages: number;
    totalPdfBytes: number;
    totalPdfSizeLabel: string;
    totalCsvFiles: number;
    totalCsvRows: number;
    totalParquetFiles: number;
    totalParquetRows: number;
    totalCidErrors: number;
    totalChecks: number;
    checksExact: number;
    checksExplained: number;
    checksWarn: number;
    pdfSpotChecksPassed: number;
  };
  documents: SourceDocument[];
  checks: AuditCheck[];
  downloads: {
    webJson: WebJsonDownload[];
    parquet: ParquetDownload[];
    reports: ReportDownload[];
  };
}
