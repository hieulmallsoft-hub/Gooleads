import { Injectable, Logger } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import {
  NETWORK_REPORT_DIMENSIONS,
  NETWORK_REPORT_METRICS,
  parseNetworkReport,
  toAdmobDate,
} from './admob-report';

const ADMOB_API_BASE = 'https://admob.googleapis.com/v1';

export type AdmobApiAccount = {
  name: string;
  publisherId: string;
  reportingTimeZone?: string;
  currencyCode?: string;
};

export type AdmobApiApp = {
  name: string;
  appId: string;
  platform?: string;
  appApprovalState?: string;
  manualAppInfo?: { displayName?: string };
  linkedAppInfo?: { appStoreId?: string; displayName?: string };
};

export class AdmobApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
  ) {
    super(message);
    this.name = 'AdmobApiError';
  }
}

/**
 * Thin client for the AdMob API v1, authenticated with an OAuth refresh token.
 * The AdMob API does not accept service accounts, so the refresh token belongs
 * to a Google user with access to the AdMob account (see scripts/admob-auth.cjs).
 */
@Injectable()
export class AdmobApiService {
  private readonly logger = new Logger(AdmobApiService.name);
  private client: OAuth2Client | null = null;

  isConfigured() {
    return Boolean(
      process.env.ADMOB_CLIENT_ID?.trim()
      && process.env.ADMOB_CLIENT_SECRET?.trim()
      && process.env.ADMOB_REFRESH_TOKEN?.trim(),
    );
  }

  missingConfig() {
    return ['ADMOB_CLIENT_ID', 'ADMOB_CLIENT_SECRET', 'ADMOB_REFRESH_TOKEN'].filter(
      (key) => !process.env[key]?.trim(),
    );
  }

  async listAccounts(): Promise<AdmobApiAccount[]> {
    const response = await this.request<{ account?: AdmobApiAccount[] }>('GET', '/accounts');
    return response.account ?? [];
  }

  async listApps(publisherId: string): Promise<AdmobApiApp[]> {
    const apps: AdmobApiApp[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ pageSize: '1000' });
      if (pageToken) query.set('pageToken', pageToken);
      const response = await this.request<{ apps?: AdmobApiApp[]; nextPageToken?: string }>(
        'GET',
        `/${accountName(publisherId)}/apps?${query}`,
      );
      apps.push(...(response.apps ?? []));
      pageToken = response.nextPageToken || undefined;
    } while (pageToken);
    return apps;
  }

  /** Network report by DATE x APP x COUNTRY for an inclusive date range. */
  async generateNetworkReport(publisherId: string, startDate: string, endDate: string) {
    const payload = await this.request<unknown>(
      'POST',
      `/${accountName(publisherId)}/networkReport:generate`,
      {
        reportSpec: {
          dateRange: { startDate: toAdmobDate(startDate), endDate: toAdmobDate(endDate) },
          dimensions: [...NETWORK_REPORT_DIMENSIONS],
          metrics: [...NETWORK_REPORT_METRICS],
          sortConditions: [{ dimension: 'DATE', order: 'ASCENDING' }],
          maxReportRows: 100_000,
        },
      },
    );
    const report = parseNetworkReport(payload);
    if (report.matchingRowCount !== null && report.matchingRowCount > report.rows.length) {
      this.logger.warn(
        `AdMob report for ${publisherId} ${startDate}..${endDate} truncated: `
        + `${report.rows.length}/${report.matchingRowCount} rows`,
      );
    }
    return report;
  }

  private getClient() {
    if (!this.isConfigured()) {
      throw new AdmobApiError(
        `AdMob chưa được cấu hình. Thiếu: ${this.missingConfig().join(', ')}`,
        503,
        'NOT_CONFIGURED',
      );
    }
    if (!this.client) {
      this.client = new OAuth2Client({
        clientId: process.env.ADMOB_CLIENT_ID!.trim(),
        clientSecret: process.env.ADMOB_CLIENT_SECRET!.trim(),
      });
      this.client.setCredentials({ refresh_token: process.env.ADMOB_REFRESH_TOKEN!.trim() });
    }
    return this.client;
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const client = this.getClient();
    let token: string | null | undefined;
    try {
      token = (await client.getAccessToken()).token;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // invalid_grant: token revoked, expired (consent screen in Testing mode) or wrong client.
      throw new AdmobApiError(
        `Không lấy được access token AdMob (${message}). Hãy chạy lại "npm run admob:auth" để lấy refresh token mới.`,
        401,
        'AUTH_FAILED',
      );
    }
    if (!token) throw new AdmobApiError('AdMob access token rỗng', 401, 'AUTH_FAILED');

    const response = await fetch(`${ADMOB_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(Number(process.env.ADMOB_REQUEST_TIMEOUT_MS ?? 120_000)),
    });
    const text = await response.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (!response.ok) {
      // Error bodies may be a single object or wrapped in the streamed array.
      const error = Array.isArray(json) ? json[0]?.error : json?.error;
      throw new AdmobApiError(
        `AdMob API ${response.status}: ${error?.message ?? (text.slice(0, 300) || response.statusText)}`,
        response.status,
        error?.status,
      );
    }
    return json as T;
  }
}

export function normalizePublisherId(value: string) {
  const trimmed = value.trim().replace(/^accounts\//, '');
  return trimmed.startsWith('pub-') ? trimmed : `pub-${trimmed}`;
}

function accountName(publisherId: string) {
  return `accounts/${encodeURIComponent(normalizePublisherId(publisherId))}`;
}
