import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdmobAccountEntity } from '../database/entities/admob-account.entity';
import { normalizePublisherId } from './admob-api.service';
import { deriveRatios } from './admob-report';

export type AdmobGroupBy = 'date' | 'app' | 'country' | 'app_date';

type RawTotals = {
  adRequests: string;
  matchedRequests: string;
  impressions: string;
  clicks: string;
  estimatedEarningsMicros: string;
};

const GROUP_COLUMNS: Record<AdmobGroupBy, { select: string; group: string; order: string }> = {
  date: {
    select: `to_char(m.metric_date, 'YYYY-MM-DD') AS "date"`,
    group: 'm.metric_date',
    order: 'm.metric_date ASC',
  },
  app: {
    select: `m.app_id AS "appId", MAX(a.display_name) AS "appName", MAX(a.platform) AS "platform",
             MAX(a.app_store_id) AS "appStoreId", MAX(a.icon_url) AS "iconUrl"`,
    group: 'm.app_id',
    order: 'SUM(m.estimated_earnings_micros) DESC',
  },
  country: {
    select: `m.country_code AS "countryCode"`,
    group: 'm.country_code',
    order: 'SUM(m.estimated_earnings_micros) DESC',
  },
  app_date: {
    select: `m.app_id AS "appId", MAX(a.display_name) AS "appName", MAX(a.icon_url) AS "iconUrl",
             to_char(m.metric_date, 'YYYY-MM-DD') AS "date"`,
    group: 'm.app_id, m.metric_date',
    order: 'm.app_id ASC, m.metric_date ASC',
  },
};

const SUMS = `
  COALESCE(SUM(m.ad_requests), 0) AS "adRequests",
  COALESCE(SUM(m.matched_requests), 0) AS "matchedRequests",
  COALESCE(SUM(m.impressions), 0) AS "impressions",
  COALESCE(SUM(m.clicks), 0) AS "clicks",
  COALESCE(SUM(m.estimated_earnings_micros), 0) AS "estimatedEarningsMicros"`;

@Injectable()
export class AdmobReportService {
  constructor(private readonly dataSource: DataSource) {}

  async listAccounts() {
    const accounts = await this.dataSource.getRepository(AdmobAccountEntity).find({
      order: { publisherId: 'ASC' },
    });
    return accounts.map((account) => ({
      publisherId: account.publisherId,
      displayName: account.displayName,
      currencyCode: account.currencyCode,
      reportingTimeZone: account.reportingTimeZone,
      status: account.status,
      lastSyncStatus: account.lastSyncStatus,
      lastSyncError: account.lastSyncError,
      lastSyncStartedAt: account.lastSyncStartedAt,
      lastSyncedAt: account.lastSyncedAt,
    }));
  }

  async listApps(publisherId: string) {
    const account = await this.getAccount(publisherId);
    return this.dataSource.query(
      `SELECT app_id AS "appId", display_name AS "displayName", platform,
              app_store_id AS "appStoreId", approval_state AS "approvalState",
              icon_url AS "iconUrl"
       FROM admob_apps
       WHERE account_id = $1
       ORDER BY display_name ASC NULLS LAST, app_id ASC`,
      [account.id],
    );
  }

  async getReport(input: {
    publisherId: string;
    startDate: string;
    endDate: string;
    groupBy: AdmobGroupBy;
    appId?: string;
    countryCode?: string;
  }) {
    const account = await this.getAccount(input.publisherId);
    const params: unknown[] = [account.id, input.startDate, input.endDate];
    const filters = ['m.account_id = $1', 'm.metric_date BETWEEN $2 AND $3'];
    if (input.appId) {
      params.push(input.appId);
      filters.push(`m.app_id = $${params.length}`);
    }
    if (input.countryCode) {
      params.push(input.countryCode.toUpperCase());
      filters.push(`m.country_code = $${params.length}`);
    }
    const where = filters.join(' AND ');
    const group = GROUP_COLUMNS[input.groupBy];

    const [rows, totals] = await Promise.all([
      this.dataSource.query(
        `SELECT ${group.select}, ${SUMS}
         FROM admob_daily_metrics m
         LEFT JOIN admob_apps a ON a.account_id = m.account_id AND a.app_id = m.app_id
         WHERE ${where}
         GROUP BY ${group.group}
         ORDER BY ${group.order}
         LIMIT 5000`,
        params,
      ),
      this.dataSource.query(`SELECT ${SUMS} FROM admob_daily_metrics m WHERE ${where}`, params),
    ]);

    return {
      publisherId: account.publisherId,
      currencyCode: account.currencyCode,
      reportingTimeZone: account.reportingTimeZone,
      lastSyncedAt: account.lastSyncedAt,
      startDate: input.startDate,
      endDate: input.endDate,
      groupBy: input.groupBy,
      totals: withRatios(totals[0]),
      rows: rows.map(withRatios),
    };
  }

  private async getAccount(publisherId: string) {
    const account = await this.dataSource
      .getRepository(AdmobAccountEntity)
      .findOneBy({ publisherId: normalizePublisherId(publisherId) });
    if (!account) throw new NotFoundException(`Chưa có dữ liệu cho AdMob ${publisherId}`);
    return account;
  }
}

function withRatios<T extends RawTotals>(row: T) {
  const totals = {
    adRequests: Number(row.adRequests),
    matchedRequests: Number(row.matchedRequests),
    impressions: Number(row.impressions),
    clicks: Number(row.clicks),
    estimatedEarningsMicros: Number(row.estimatedEarningsMicros),
  };
  return { ...row, ...totals, ...deriveRatios(totals) };
}
