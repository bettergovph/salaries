export function fmtPhpCompact(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e9) return `₱${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `₱${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `₱${(v / 1e3).toFixed(1)}K`;
  return `₱${v.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtPhpExact(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `₱${v.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtUsd(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `USD ${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtInt(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return Math.round(v).toLocaleString('en-US');
}

export function fmtPct(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const prefix = signed && v > 0 ? '+' : '';
  return `${prefix}${v.toFixed(1)}%`;
}

export const SECTOR_COLORS: Record<string, string> = {
  NGAs: '#0b4fd9',
  GOCCs: '#b8893a',
  'Water Districts': '#08286e',
  SUCs: '#4a6b5a',
  'Private Sector': '#64748b',
  LGUs: '#c8102e',
  Unknown: '#8a95aa',
  'Other / Unclassified': '#8a95aa',
};

export function sectorBadgeClass(sector: string): string {
  switch (sector) {
    case 'NGAs':
      return 'badge badge-nga';
    case 'GOCCs':
      return 'badge badge-gocc';
    case 'Water Districts':
      return 'badge badge-wd';
    case 'SUCs':
      return 'badge badge-suc';
    default:
      return 'badge badge-other';
  }
}

export function fmtYearText(text: string): string {
  return text.replace(/\bCY\s+(\d{4})\b/g, 'Year $1');
}

export function exportRowsToCsv<T extends object>(
  rows: T[],
  columns: { key: keyof T; label: string }[],
  filename: string
) {
  const esc = (val: unknown) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const header = columns.map((c) => esc(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => esc(r[c.key])).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + header + '\n' + body], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
