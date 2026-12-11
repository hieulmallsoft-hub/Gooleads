export type AdmobPreset = 'last7' | 'last14' | 'last30' | 'last90' | 'thisMonth' | 'lastMonth';

export const ADMOB_PRESETS: Array<{ value: AdmobPreset; label: string }> = [
  { value: 'last7', label: '7 ngày qua' },
  { value: 'last14', label: '14 ngày qua' },
  { value: 'last30', label: '30 ngày qua' },
  { value: 'last90', label: '90 ngày qua' },
  { value: 'thisMonth', label: 'Tháng này' },
  { value: 'lastMonth', label: 'Tháng trước' },
];

export type DateRange = { startDate: string; endDate: string };

function isoLocal(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(isoDate: string, days: number) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysInclusive(range: DateRange) {
  return Math.round(
    (Date.parse(`${range.endDate}T00:00:00Z`) - Date.parse(`${range.startDate}T00:00:00Z`)) / 86_400_000,
  ) + 1;
}

/** "Last N days" includes today, matching the AdMob console. */
export function admobPresetRange(preset: AdmobPreset, now = new Date()): DateRange {
  const today = isoLocal(now);
  switch (preset) {
    case 'last7':
      return { startDate: addDays(today, -6), endDate: today };
    case 'last14':
      return { startDate: addDays(today, -13), endDate: today };
    case 'last90':
      return { startDate: addDays(today, -89), endDate: today };
    case 'thisMonth':
      return { startDate: `${today.slice(0, 8)}01`, endDate: today };
    case 'lastMonth': {
      const firstOfThisMonth = `${today.slice(0, 8)}01`;
      const endDate = addDays(firstOfThisMonth, -1);
      return { startDate: `${endDate.slice(0, 8)}01`, endDate };
    }
    case 'last30':
    default:
      return { startDate: addDays(today, -29), endDate: today };
  }
}

/** The same number of days immediately before the range. */
export function previousRange(range: DateRange): DateRange {
  const length = daysInclusive(range);
  return { startDate: addDays(range.startDate, -length), endDate: addDays(range.startDate, -1) };
}

/**
 * Period-over-period change. 'new' when the previous period was (almost) empty:
 * zero, or under 1% of the current value, where a percentage is meaningless.
 */
export function percentChange(
  current: number | null | undefined,
  previous: number | null | undefined,
): number | 'new' | null {
  if (current === null || current === undefined || previous === null || previous === undefined) return null;
  if (previous === 0) return current === 0 ? null : 'new';
  if (Math.abs(previous) * 100 < Math.abs(current)) return 'new';
  return (current - previous) / Math.abs(previous);
}

export function formatMoney(value: number | null | undefined, currencyCode: string | null) {
  if (value === null || value === undefined) return '—';
  const digits = Math.abs(value) < 100 ? 2 : 0;
  if (!currencyCode) {
    return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits }).format(value);
  }
  try {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency: currencyCode,
      minimumFractionDigits: currencyCode === 'VND' ? 0 : Math.min(digits, 2),
      maximumFractionDigits: currencyCode === 'VND' ? 0 : digits,
    }).format(value);
  } catch {
    return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits }).format(value)} ${currencyCode}`;
  }
}

export function formatInteger(value: number) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value);
}

export function formatRate(value: number | null | undefined) {
  if (value === null || value === undefined) return '—';
  return `${(value * 100).toFixed(2)}%`;
}

let regionNames: Intl.DisplayNames | null | undefined;

export function countryName(code: string) {
  if (!code || code === 'ZZ') return 'Không xác định';
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['vi'], { type: 'region' });
    } catch {
      regionNames = null;
    }
  }
  try {
    const name = regionNames?.of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}
