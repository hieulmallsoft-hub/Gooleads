import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { fetchStoreListing } from './store-listing';

const REFRESH_DAYS = 7;

@Injectable()
export class StoreListingService {
  private readonly logger = new Logger(StoreListingService.name);
  private running = false;

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Refresh listings (developer, title, icon) for every app known from AdMob or
   * promoted by a Google Ads App campaign, at most once per REFRESH_DAYS.
   * Lookup failures are logged and retried on the next refresh.
   */
  async refreshDue() {
    if (this.running) return;
    this.running = true;
    try {
      const due: Array<{ appStoreId: string; platform: string | null }> = await this.dataSource.query(
        `WITH known AS (
           SELECT app_store_id AS id, platform FROM admob_apps WHERE app_store_id IS NOT NULL AND app_store_id <> ''
           UNION ALL
           SELECT app_id, NULL FROM campaigns WHERE app_id IS NOT NULL AND app_id <> ''
         ),
         distinct_known AS (
           SELECT id, MAX(platform) AS platform FROM known GROUP BY id
         )
         SELECT k.id AS "appStoreId", k.platform
         FROM distinct_known k
         LEFT JOIN store_listings l ON l.app_store_id = k.id
         WHERE l.checked_at IS NULL OR l.checked_at < NOW() - make_interval(days => $1)`,
        [REFRESH_DAYS],
      );

      for (const app of due) {
        let listing = null;
        try {
          listing = await fetchStoreListing(app.appStoreId, app.platform);
        } catch (error) {
          this.logger.warn(
            `Store listing lookup failed for ${app.appStoreId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        // Keep previous values when a lookup fails; checked_at still advances.
        await this.dataSource.query(
          `INSERT INTO store_listings (app_store_id, platform, title, developer_id, developer_name, icon_url, checked_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (app_store_id) DO UPDATE SET
             platform = COALESCE(EXCLUDED.platform, store_listings.platform),
             title = COALESCE(EXCLUDED.title, store_listings.title),
             developer_id = COALESCE(EXCLUDED.developer_id, store_listings.developer_id),
             developer_name = COALESCE(EXCLUDED.developer_name, store_listings.developer_name),
             icon_url = COALESCE(EXCLUDED.icon_url, store_listings.icon_url),
             checked_at = NOW(),
             updated_at = NOW()`,
          [
            app.appStoreId,
            listing?.platform ?? app.platform ?? null,
            listing?.title ?? null,
            listing?.developerId ?? null,
            listing?.developerName ?? null,
            listing?.iconUrl ?? null,
          ],
        );
        if (listing?.iconUrl) {
          await this.dataSource.query(
            `UPDATE admob_apps SET icon_url = $2, icon_checked_at = NOW() WHERE app_store_id = $1`,
            [app.appStoreId, listing.iconUrl],
          );
        }
      }
    } finally {
      this.running = false;
    }
  }
}
