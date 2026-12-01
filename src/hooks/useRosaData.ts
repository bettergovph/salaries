import { useEffect, useRef, useState } from 'react';
import type {
  AgencyRow,
  DepartmentRecord,
  OfficialRecord,
  OverviewData,
  PersonDirectoryRecord,
  SelectedYear,
  SourcesMethodologyData,
  YearDataset,
} from '../types';

interface RawYearPayload {
  year: number;
  officials: unknown[][];
  agencyRows: unknown[][];
}

interface RawPeoplePayload {
  totalCount: number;
  sectors: string[];
  tiers: string[];
  agencies: string[];
  rows: unknown[][];
}

function hydrateYear(raw: RawYearPayload): YearDataset {
  const officials: OfficialRecord[] = raw.officials.map((r) => ({
    rank: r[0] as number | null,
    name: String(r[1] ?? ''),
    unit: String(r[2] ?? ''),
    agency: String(r[3] ?? ''),
    sector: String(r[4] ?? ''),
    position: String(r[5] ?? ''),
    tier: String(r[6] ?? 'Other'),
    posCount: Number(r[7] ?? 1),
    total: Number(r[8] ?? 0),
    basic: r[9] === null ? null : Number(r[9]),
    pera: r[10] === null ? null : Number(r[10]),
    allowances: r[11] === null ? null : Number(r[11]),
    bonuses: r[12] === null ? null : Number(r[12]),
    others: r[13] === null ? null : Number(r[13]),
    priorAdj: r[14] === null ? null : Number(r[14]),
    eme: r[15] === null ? null : Number(r[15]),
    ibPeso: r[16] === null ? null : Number(r[16]),
    ibUsd: r[17] === null ? null : Number(r[17]),
    cif: r[18] === null || r[18] === undefined ? null : Number(r[18]),
  }));

  const agencyRows: AgencyRow[] = raw.agencyRows.map((r) => ({
    sector: String(r[0] ?? ''),
    region: String(r[1] ?? ''),
    agency: String(r[2] ?? ''),
    name: String(r[3] ?? ''),
    position: String(r[4] ?? ''),
    tier: String(r[5] ?? 'Other'),
    amount: Number(r[6] ?? 0),
  }));

  return { year: raw.year, officials, agencyRows };
}

function hydratePeople(raw: RawPeoplePayload): PersonDirectoryRecord[] {
  const { sectors, tiers, agencies, rows } = raw;
  return rows.map((r) => {
    const slug = String(r[0] ?? '');
    const name = String(r[1] ?? '');
    const firstYear = Number(r[2] ?? 0);
    const lastYear = Number(r[3] ?? 0);
    const yearsCount = Number(r[4] ?? 1);
    const total = Number(r[5] ?? 0);
    const peakAmount = Number(r[6] ?? 0);
    const peakYear = Number(r[7] ?? lastYear);
    const latestAmount = Number(r[8] ?? 0);
    const sector = sectors[Number(r[9] ?? 0)] ?? 'Unknown';
    const agency = agencies[Number(r[10] ?? 0)] ?? '';
    const tier = tiers[Number(r[11] ?? 0)] ?? 'Other';
    const position = String(r[12] ?? '');
    const agIds = (r[13] as number[] | undefined) ?? [];
    const agList = agIds.map((id) => agencies[id] ?? '').filter(Boolean);
    const unitIds = (r[15] as number[] | undefined) ?? [];
    const unitList = unitIds.map((id) => agencies[id] ?? '').filter(Boolean);
    const agenciesText = agList.join('; ');
    const histRaw = (r[14] as unknown[][] | undefined) ?? [];
    const history = histRaw.map((h) => ({
      year: Number(h[0] ?? 0),
      amount: Number(h[1] ?? 0),
      rank: h[2] === null || h[2] === undefined ? null : Number(h[2]),
      posCount: Number(h[3] ?? 1),
    }));

    return {
      slug,
      name,
      firstYear,
      lastYear,
      yearsCount,
      total,
      avgAnnual: yearsCount > 0 ? total / yearsCount : total,
      peakAmount,
      peakYear,
      latestAmount,
      sector,
      agency,
      tier,
      position,
      agencies: agList,
      agenciesText,
      searchKey: `${name} ${agency} ${agenciesText} ${unitList.join(' ')} ${position} ${tier} ${sector}`.toLowerCase(),
      history,
    };
  });
}

export function useRosaData(selectedYear: SelectedYear, needPeople: boolean) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [departments, setDepartments] = useState<DepartmentRecord[]>([]);
  const [sourcesData, setSourcesData] = useState<SourcesMethodologyData | null>(null);
  const [yearData, setYearData] = useState<YearDataset | null>(null);
  const [people, setPeople] = useState<PersonDirectoryRecord[] | null>(null);
  const [loadingBase, setLoadingBase] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const yearCache = useRef<Map<number, YearDataset>>(new Map());
  const peopleRequested = useRef(false);

  const fetchYear = selectedYear === 'ALL' ? (overview?.latestYear ?? 2025) : selectedYear;

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/data/overview.json').then((r) => {
        if (!r.ok) throw new Error(`Failed to load overview.json (${r.status})`);
        return r.json();
      }),
      fetch('/data/departments.json').then((r) => {
        if (!r.ok) throw new Error(`Failed to load departments.json (${r.status})`);
        return r.json();
      }),
      fetch('/data/sources_methodology.json').then((r) => {
        if (!r.ok) throw new Error(`Failed to load sources_methodology.json (${r.status})`);
        return r.json();
      }),
    ])
      .then(([ov, depts, src]: [OverviewData, DepartmentRecord[], SourcesMethodologyData]) => {
        if (!active) return;
        // Hide 2002 for now so the timeline is a continuous 2009–2024 series
        const filteredOverview: OverviewData = {
          ...ov,
          years: ov.years.filter((y) => y >= 2009),
          byYear: ov.byYear.filter((y) => y.year >= 2009),
        };
        const filteredDocs = src.documents.filter((d) => d.year >= 2009);
        const filteredChecks = src.checks.filter((c) => c.year >= 2009);
        const totalPdfBytes = filteredDocs.reduce((acc, d) => acc + d.sizeBytes, 0);
        const filteredSources: SourcesMethodologyData = {
          ...src,
          documents: filteredDocs,
          checks: filteredChecks,
          summary: {
            ...src.summary,
            totalPdfs: filteredDocs.length,
            yearsCovered: src.summary.yearsCovered.filter((y) => y >= 2009),
            missingYears: [],
            totalPdfPages: filteredDocs.reduce((acc, d) => acc + d.pages, 0),
            totalPdfBytes,
            totalPdfSizeLabel: `${(totalPdfBytes / (1024 * 1024)).toFixed(2)} MB`,
            totalCsvFiles: filteredDocs.reduce((acc, d) => acc + d.tablesExtracted, 0),
            totalCsvRows: filteredDocs.reduce((acc, d) => acc + d.rawCsvRows, 0),
            totalChecks: filteredChecks.length,
            checksExact: filteredChecks.filter((c) => c.status === 'EXACT').length,
            checksExplained: filteredChecks.filter((c) => c.status === 'EXPLAINED').length,
            checksWarn: filteredChecks.filter((c) => c.status === 'WARN').length,
            pdfSpotChecksPassed: filteredDocs.filter((d) => d.pdfSpotCheck?.verified).length,
          },
          downloads: {
            ...src.downloads,
            parquet: src.downloads.parquet.filter((p) => p.dataset !== 'cy2002_details'),
          },
        };
        setOverview(filteredOverview);
        setDepartments(depts);
        setSourcesData(filteredSources);
        setLoadingBase(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(String(err));
        setLoadingBase(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const cached = yearCache.current.get(fetchYear);
    if (cached) {
      Promise.resolve().then(() => {
        if (active) setYearData(cached);
      });
      return () => {
        active = false;
      };
    }
    fetch(`/data/years/${fetchYear}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to load years/${fetchYear}.json (${r.status})`);
        return r.json();
      })
      .then((raw: RawYearPayload) => {
        const hydrated = hydrateYear(raw);
        yearCache.current.set(fetchYear, hydrated);
        if (!active) return;
        setYearData(hydrated);
      })
      .catch((err) => {
        if (!active) return;
        setError(String(err));
      });
    return () => {
      active = false;
    };
  }, [fetchYear]);

  useEffect(() => {
    if (!needPeople || people !== null || peopleRequested.current) return;
    peopleRequested.current = true;
    let active = true;
    fetch('/data/people.json')
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to load people.json (${r.status})`);
        return r.json();
      })
      .then((raw: RawPeoplePayload) => {
        const hydrated = hydratePeople(raw);
        if (!active) return;
        setPeople(hydrated);
      })
      .catch((err) => {
        peopleRequested.current = false;
        if (!active) return;
        setError(String(err));
      });
    return () => {
      active = false;
    };
  }, [needPeople, people]);

  const loadingYear = !error && (yearData === null || yearData.year !== fetchYear);
  const loadingPeople = !error && needPeople && people === null;

  return {
    overview,
    departments,
    sourcesData,
    yearData,
    people,
    loadingBase,
    loadingYear,
    loadingPeople,
    error,
  };
}
