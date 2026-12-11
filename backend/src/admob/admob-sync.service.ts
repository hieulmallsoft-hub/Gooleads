import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdmobAccountEntity } from '../database/entities/admob-account.entity';
import { AdmobApiService, normalizePublisherId, type AdmobApiApp } from './admob-api.service';
import { fetchStoreIcon } from './admob-icon';
import { addDays, chunkDateRange, todayInTimeZone, type AdmobMetricRow } from './admob-report';

const UPSERT_BATCH_SIZE = 500;
// DATE x APP x COUNTRY can reach thousands of rows per day; 7-day chunks keep
// each report well under the 100k row cap.
const REPORT_CHUNK_DAYS = 7;
const ICON_REFRESH_DAYS = 7;

export type AdmobSyncResult = {
  publisherId: string;
  startDate: string;
  endDate: string;
  apps: number;
  rows: number;
};

@Injectable()
export class AdmobSyncService {
  private readonly logger = new Logger(AdmobSyncService.name);
  private readonly running = new Set<string>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly api: AdmobApiService,
  ) {}

  isRunning(publisherId: string) {
    return this.running.has(normalizePublisherId(publisherId));
  }

  /** Fetch the publisher accounts visible to the refresh token and upsert them. */
  async discoverAccounts() {
    const accounts = await this.api.listAccounts();
    const repository = this.dataSource.getRepository(AdmobAccountEntity);
    const saved: AdmobAccountEntity[] = [];
    for (const account of accounts) {
      const publisherId = normalizePublisherId(account.publisherId);
      const existing = await repository.findOneBy({ publisherId });
      saved.push(
        await repository.save(
          repository.merge(existing ?? repository.create({ publisherId, status: 'ACTIVE' }), {
            displayName: existing?.displayName ?? publisherId,
            currencyCode: account.currencyCode ?? null,
            reportingTimeZone: account.reportingTimeZone ?? null,
          }),
        ),
      );
    }
    return saved;
  }

  /**
   * Sync apps and daily network metrics for one account. Without dates it re-syncs
   * the last ADMOB_RESYNC_DAYS days (AdMob revises recent earnings), or backfills
   * ADMOB_INITIAL_BACKFILL_DAYS days on the first sync.
   */
  async syncAccount(
    publisherIdInput: string,
    range: { startDate?: string; endDate?: string } = {},
  ): Promise<AdmobSyncResult> {
    const publisherId = normalizePublisherId(publisherIdInput);
    const repository = this.dataSource.getRepository(AdmobAccountEntity);
    let account = await repository.findOneBy({ publisherId });
    if (!account) {
      await this.discoverAccounts();
      account = await repository.findOneBy({ publisherId });
    }
    if (!account) {
      throw new NotFoundException(
        `Tài khoản Google đã cấp quyền không truy cập được AdMob ${publisherId}`,
      );
    }
    if (this.running.has(publisherId)) {
      throw new ConflictException(`AdMob ${publisherId} đang được đồng bộ`);
    }

    const endDate = range.endDate ?? todayInTimeZone(account.reportingTimeZone);
    const startDate = range.startDate ?? addDays(
      endDate,
      -((account.lastSyncedAt ? positiveInt(process.env.ADMOB_RESYNC_DAYS, 3)
        : positiveInt(process.env.ADMOB_INITIAL_BACKFILL_DAYS, 90)) - 1),
    );

    this.running.add(publisherId);
    await repository.update(account.id, {
      lastSyncStatus: 'RUNNING',
      lastSyncStartedAt: new Date(),
      lastSyncError: null,
    });

    try {
      const apps = await this.api.listApps(publisherId);
      await this.upsertApps(account.id, apps);
      await this.refreshIcons(account.id);

      let rowCount = 0;
      for (const chunk of chunkDateRange(startDate, endDate, REPORT_CHUNK_DAYS)) {
        const report = await this.api.generateNetworkReport(publisherId, chunk.startDate, chunk.endDate);
        await this.replaceMetrics(
          account.id,
          chunk.startDate,
          chunk.endDate,
          report.rows,
          report.currencyCode ?? account.currencyCode,
        );
        await this.upsertReportOnlyApps(account.id, report.rows);
        rowCount += report.rows.length;
      }

      await repository.update(account.id, {
        lastSyncStatus: 'COMPLETED',
        lastSyncedAt: new Date(),
        lastSyncError: null,
      });
      this.logger.log(`AdMob ${publisherId} synced ${startDate}..${endDate}: ${rowCount} rows`);
      return { publisherId, startDate, endDate, apps: apps.length, rows: rowCount };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await repository.update(account.id, {
        lastSyncStatus: 'FAILED',
        lastSyncError: message.slice(0, 2000),
      });
      throw error;
    } finally {
      this.running.delete(publisherId);
    }
  }

  private async upsertApps(accountId: string, apps: AdmobApiApp[]) {
    for (const batch of batches(apps, UPSERT_BATCH_SIZE)) {
      const params: unknown[] = [];
      const values = batch.map((app) => {
        params.push(
          accountId,
          app.appId,
          app.platform ?? null,
          app.linkedAppInfo?.displayName ?? app.manualAppInfo?.displayName ?? null,
          app.linkedAppInfo?.appStoreId ?? null,
          app.appApprovalState ?? null,
        );
        return placeholders(params.length - 5, 6);
      });
      await this.dataSource.query(
        `INSERT INTO admob_apps (account_id, app_id, platform, display_name, app_store_id, approval_state)
         VALUES ${values.join(', ')}
         ON CONFLICT (account_id, app_id) DO UPDATE SET
           platform = EXCLUDED.platform,
           display_name = EXCLUDED.display_name,
           app_store_id = EXCLUDED.app_store_id,
           approval_state = EXCLUDED.approval_state,
           updated_at = NOW()`,
        params,
      );
    }
  }

  /** Store icons for apps not checked in the last ICON_REFRESH_DAYS days; never fails the sync. */
  private async refreshIcons(accountId: string) {
    const apps: Array<{ id: string; platform: string | null; appStoreId: string }> = await this.dataSource.query(
      `SELECT id, platform, app_store_id AS "appStoreId"
       FROM admob_apps
       WHERE account_id = $1
         AND app_store_id IS NOT NULL
         AND (icon_checked_at IS NULL OR icon_checked_at < NOW() - make_interval(days => $2))`,
      [accountId, ICON_REFRESH_DAYS],
    );
    for (const app of apps) {
      let iconUrl: string | null = null;
      try {
        iconUrl = await fetchStoreIcon(app.platform, app.appStoreId);
      } catch (error) {
        this.logger.warn(
          `AdMob icon lookup failed for ${app.appStoreId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      await this.dataSource.query(
        `UPDATE admob_apps SET icon_url = COALESCE($2, icon_url), icon_checked_at = NOW() WHERE id = $1`,
        [app.id, iconUrl],
      );
    }
  }

  /** Apps removed from the account can still appear in historical reports. */
  private async upsertReportOnlyApps(accountId: string, rows: AdmobMetricRow[]) {
    const labels = new Map<string, string | null>();
    for (const row of rows) if (!labels.has(row.appId)) labels.set(row.appId, row.appLabel);
    for (const batch of batches([...labels], UPSERT_BATCH_SIZE)) {
      const params: unknown[] = [];
      const values = batch.map(([appId, label]) => {
        params.push(accountId, appId, label);
        return placeholders(params.length - 2, 3);
      });
      await this.dataSource.query(
        `INSERT INTO admob_apps (account_id, app_id, display_name)
         VALUES ${values.join(', ')}
         ON CONFLICT (account_id, app_id) DO UPDATE SET
           display_name = COALESCE(admob_apps.display_name, EXCLUDED.display_name)`,
        params,
      );
    }
  }

  /**
   * Replace the metrics of a date range in one transaction, so rows AdMob no
   * longer reports (e.g. reassigned countries) do not linger.
   */
  private async replaceMetrics(
    accountId: string,
    startDate: string,
    endDate: string,
    rows: AdmobMetricRow[],
    currencyCode: string | null,
  ) {
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `DELETE FROM admob_daily_metrics
         WHERE account_id = $1 AND metric_date BETWEEN $2 AND $3`,
        [accountId, startDate, endDate],
      );
      for (const batch of batches(rows, UPSERT_BATCH_SIZE)) {
        const params: unknown[] = [];
        const values = batch.map((row) => {
          params.push(
            accountId,
            row.metricDate,
            row.appId,
            row.countryCode,
            row.adRequests,
            row.matchedRequests,
            row.impressions,
            row.clicks,
            row.estimatedEarningsMicros,
            currencyCode,
          );
          return placeholders(params.length - 9, 10);
        });
        // ON CONFLICT guards against duplicate keys within one report response.
        await manager.query(
          `INSERT INTO admob_daily_metrics (
             account_id, metric_date, app_id, country_code, ad_requests, matched_requests,
             impressions, clicks, estimated_earnings_micros, currency_code
           )
           VALUES ${values.join(', ')}
           ON CONFLICT (account_id, metric_date, app_id, country_code) DO UPDATE SET
             ad_requests = admob_daily_metrics.ad_requests + EXCLUDED.ad_requests,
             matched_requests = admob_daily_metrics.matched_requests + EXCLUDED.matched_requests,
             impressions = admob_daily_metrics.impressions + EXCLUDED.impressions,
             clicks = admob_daily_metrics.clicks + EXCLUDED.clicks,
             estimated_earnings_micros =
               admob_daily_metrics.estimated_earnings_micros + EXCLUDED.estimated_earnings_micros,
             synced_at = NOW()`,
          params,
        );
      }
    });
  }
}

function placeholders(start: number, count: number) {
  return `(${Array.from({ length: count }, (_, index) => `$${start + index}`).join(', ')})`;
}

function batches<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

function positiveInt(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
