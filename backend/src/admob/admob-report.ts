// Pure helpers for the AdMob API: date handling and report parsing.
// Kept free of Nest/DB dependencies so they can be unit tested directly.

export type AdmobDate = { year: number; month: number; day: number };

export type AdmobMetricRow = {
  metricDate: string; // YYYY-MM-DD, in the account's reporting time zone
  appId: string; // ca-app-pub-XXXX~YYYY
  appLabel: string | null;
  countryCode: string;
  adRequests: number;
  matchedRequests: number;
  impressions: number;
  clicks: number;
  estimatedEarningsMicros: number;
};

export type ParsedNetworkReport = {
  currencyCode: string | null;
  rows: AdmobMetricRow[];
  matchingRowCount: number | null;
};

export const NETWORK_REPORT_METRICS = [
  'AD_REQUESTS',
  'MATCHED_REQUESTS',
  'IMPRESSIONS',
  'CLICKS',
  'ESTIMATED_EARNINGS',
] as const;

export const NETWORK_REPORT_DIMENSIONS = ['DATE', 'APP', 'COUNTRY'] as const;

export const UNKNOWN_COUNTRY = 'ZZ';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: string) {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

export function toAdmobDate(isoDate: string): AdmobDate {
  if (!isIsoDate(isoDate)) throw new Error(`Invalid date: ${isoDate}`);
  const [year, month, day] = isoDate.split('-').map(Number);
  return { year, month, day };
}

export function addDays(isoDate: string, days: number) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(startDate: string, endDate: string) {
  return Math.round(
    (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000,
  );
}

/** Today's date (YYYY-MM-DD) in an IANA time zone; AdMob reports in the account's zone. */
export function todayInTimeZone(timeZone: string | null | undefined, now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Split an inclusive date range into inclusive chunks of at most `chunkDays` days. */
export function chunkDateRange(startDate: string, endDate: string, chunkDays: number) {
  if (daysBetween(startDate, endDate) < 0) return [];
  const chunks: Array<{ startDate: string; endDate: string }> = [];
  let cursor = startDate;
  while (daysBetween(cursor, endDate) >= 0) {
    const chunkEnd = addDays(cursor, chunkDays - 1);
    const end = daysBetween(chunkEnd, endDate) >= 0 ? chunkEnd : endDate;
    chunks.push({ startDate: cursor, endDate: end });
    cursor = addDays(end, 1);
  }
  return chunks;
}

type MetricValue = { integerValue?: string; doubleValue?: number; microsValue?: string };
type DimensionValue = { value?: string; displayLabel?: string };
type ReportChunk = {
  header?: { localizationSettings?: { currencyCode?: string } };
  row?: {
    dimensionValues?: Record<string, DimensionValue>;
    metricValues?: Record<string, MetricValue>;
  };
  footer?: { matchingRowCount?: string; warnings?: unknown[] };
};

function metricNumber(value: MetricValue | undefined) {
  if (!value) return 0;
  const raw = value.microsValue ?? value.integerValue ?? value.doubleValue ?? 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function reportDate(value: string | undefined) {
  if (!value || !/^\d{8}$/.test(value)) return null;
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

/** Parse the streamed array returned by accounts.networkReport.generate. */
export function parseNetworkReport(payload: unknown): ParsedNetworkReport {
  const chunks: ReportChunk[] = Array.isArray(payload) ? payload : payload ? [payload as ReportChunk] : [];
  let currencyCode: string | null = null;
  let matchingRowCount: number | null = null;
  const rows: AdmobMetricRow[] = [];

  for (const chunk of chunks) {
    if (chunk.header?.localizationSettings?.currencyCode) {
      currencyCode = chunk.header.localizationSettings.currencyCode;
    }
    if (chunk.footer?.matchingRowCount !== undefined) {
      const count = Number(chunk.footer.matchingRowCount);
      matchingRowCount = Number.isFinite(count) ? count : null;
    }
    const row = chunk.row;
    if (!row) continue;

    const dimensions = row.dimensionValues ?? {};
    const metrics = row.metricValues ?? {};
    const metricDate = reportDate(dimensions.DATE?.value);
    const appId = dimensions.APP?.value?.trim();
    if (!metricDate || !appId) continue;

    rows.push({
      metricDate,
      appId,
      appLabel: dimensions.APP?.displayLabel?.trim() || null,
      countryCode: dimensions.COUNTRY?.value?.trim().toUpperCase() || UNKNOWN_COUNTRY,
      adRequests: metricNumber(metrics.AD_REQUESTS),
      matchedRequests: metricNumber(metrics.MATCHED_REQUESTS),
      impressions: metricNumber(metrics.IMPRESSIONS),
      clicks: metricNumber(metrics.CLICKS),
      estimatedEarningsMicros: metricNumber(metrics.ESTIMATED_EARNINGS),
    });
  }

  return { currencyCode, rows, matchingRowCount };
}

/** Derived ratios computed from summed raw counts. */
export function deriveRatios(totals: {
  adRequests: number;
  matchedRequests: number;
  impressions: number;
  clicks: number;
  estimatedEarningsMicros: number;
}) {
  const earnings = totals.estimatedEarningsMicros / 1_000_000;
  return {
    estimatedEarnings: Math.round(earnings * 1_000_000) / 1_000_000,
    ecpm: totals.impressions ? (earnings / totals.impressions) * 1000 : null,
    matchRate: totals.adRequests ? totals.matchedRequests / totals.adRequests : null,
    showRate: totals.matchedRequests ? totals.impressions / totals.matchedRequests : null,
    ctr: totals.impressions ? totals.clicks / totals.impressions : null,
  };
}
