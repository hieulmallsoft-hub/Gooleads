import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GoogleAdsAccountEntity } from '../database/entities/google-ads-account.entity';
import type { AuthenticatedUser } from '../modules/auth/auth.guard';
import { CampaignAccessService } from '../modules/auth/campaign-access.service';
import { convertCurrency, profitTotals, sumTotals } from './stores-math';

const UNKNOWN_STORE = 'unknown';

type CampaignRow = {
  appId: string;
  customerId: string;
  accountName: string | null;
  currencyCode: string | null;
  campaignId: string;
  name: string;
  status: string;
  costMicros: string;
  conversions: string;
  clicks: string;
  impressions: string;
};

type AdmobRow = {
  appStoreId: string;
  appName: string | null;
  platform: string | null;
  iconUrl: string | null;
  currencyCode: string | null;
  earningsMicros: string;
  impressions: string;
  adRequests: string;
};

type ListingRow = {
  appStoreId: string;
  platform: string | null;
  title: string | null;
  developerId: string | null;
  developerName: string | null;
  iconUrl: string | null;
};

export type StoreCampaign = {
  customerId: string;
  accountName: string | null;
  campaignId: string;
  name: string;
  status: string;
  spend: number | null; // in the report currency; null when it cannot be converted
  spendOriginal: number;
  spendCurrency: string | null;
  installs: number;
  clicks: number;
  impressions: number;
};

@Injectable()
export class StoresService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly campaignAccess: CampaignAccessService,
  ) {}

  async getStores(user: AuthenticatedUser, startDate: string, endDate: string) {
    const accounts = await this.dataSource.getRepository(GoogleAdsAccountEntity).findBy({ status: 'ACTIVE' });
    const customerIds = accounts
      .map((account) => account.customerId)
      .filter((customerId) => this.campaignAccess.canViewCustomer(user, customerId));

    const [campaignRows, admobRows, adsCoverage] = await Promise.all([
      customerIds.length ? this.campaignRows(customerIds, startDate, endDate) : Promise.resolve([]),
      this.admobRows(startDate, endDate),
      customerIds.length
        ? this.dataSource.query(
            `SELECT to_char(MIN(m.metric_date), 'YYYY-MM-DD') AS "firstDate"
             FROM campaign_daily_metrics m
             JOIN campaigns c ON c.id = m.campaign_id
             JOIN google_ads_accounts ga ON ga.id = c.account_id
             WHERE ga.customer_id = ANY($1)`,
            [customerIds],
          )
        : Promise.resolve([{ firstDate: null }]),
    ]);

    const appStoreIds = [...new Set([...campaignRows.map((row) => row.appId), ...admobRows.map((row) => row.appStoreId)])];
    const listings: ListingRow[] = appStoreIds.length
      ? await this.dataSource.query(
          `SELECT app_store_id AS "appStoreId", platform, title, developer_id AS "developerId",
                  developer_name AS "developerName", icon_url AS "iconUrl"
           FROM store_listings WHERE app_store_id = ANY($1)`,
          [appStoreIds],
        )
      : [];
    const listingById = new Map(listings.map((row) => [row.appStoreId, row]));

    // Report in the AdMob currency when there is one, otherwise the Ads currency.
    const currency = (admobRows.find((row) => row.currencyCode)?.currencyCode
      ?? campaignRows.find((row) => row.currencyCode)?.currencyCode
      ?? 'USD').toUpperCase();
    const missingRates = new Set<string>();
    const convert = (amount: number, from: string | null) => {
      const value = convertCurrency(amount, from, currency);
      if (value === null) missingRates.add(`${(from ?? '').toUpperCase()}_${currency}`);
      return value;
    };

    type AppAggregate = {
      appStoreId: string;
      title: string | null;
      platform: string | null;
      iconUrl: string | null;
      earnings: number;
      admobImpressions: number;
      hasAdmob: boolean;
      campaigns: StoreCampaign[];
    };
    const apps = new Map<string, AppAggregate>();
    const appFor = (appStoreId: string) => {
      let app = apps.get(appStoreId);
      if (!app) {
        const listing = listingById.get(appStoreId);
        app = {
          appStoreId,
          title: listing?.title ?? null,
          platform: listing?.platform ?? null,
          iconUrl: listing?.iconUrl ?? null,
          earnings: 0,
          admobImpressions: 0,
          hasAdmob: false,
          campaigns: [],
        };
        apps.set(appStoreId, app);
      }
      return app;
    };

    for (const row of admobRows) {
      const app = appFor(row.appStoreId);
      app.hasAdmob = true;
      app.title ??= row.appName;
      app.platform ??= row.platform;
      app.iconUrl ??= row.iconUrl;
      app.earnings += convert(Number(row.earningsMicros) / 1_000_000, row.currencyCode) ?? 0;
      app.admobImpressions += Number(row.impressions);
    }

    for (const row of campaignRows) {
      const spendOriginal = Number(row.costMicros) / 1_000_000;
      appFor(row.appId).campaigns.push({
        customerId: row.customerId,
        accountName: row.accountName,
        campaignId: row.campaignId,
        name: row.name,
        status: row.status,
        spend: convert(spendOriginal, row.currencyCode),
        spendOriginal,
        spendCurrency: row.currencyCode,
        installs: Number(row.conversions),
        clicks: Number(row.clicks),
        impressions: Number(row.impressions),
      });
    }

    const stores = new Map<string, { id: string; name: string; apps: ReturnType<typeof finishApp>[] }>();
    function finishApp(app: AppAggregate) {
      app.campaigns.sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0));
      const spend = app.campaigns.reduce((sum, campaign) => sum + (campaign.spend ?? 0), 0);
      const installs = app.campaigns.reduce((sum, campaign) => sum + campaign.installs, 0);
      return {
        appStoreId: app.appStoreId,
        title: app.title,
        platform: app.platform,
        iconUrl: app.iconUrl,
        hasAdmob: app.hasAdmob,
        admobImpressions: app.admobImpressions,
        campaigns: app.campaigns,
        ...profitTotals(app.earnings, spend, installs),
      };
    }
    for (const app of apps.values()) {
      const listing = listingById.get(app.appStoreId);
      const id = listing?.developerId ?? UNKNOWN_STORE;
      const store = stores.get(id) ?? {
        id,
        name: listing?.developerName ?? 'Chưa xác định store',
        apps: [],
      };
      store.apps.push(finishApp(app));
      stores.set(id, store);
    }

    const storeList = [...stores.values()].map((store) => {
      store.apps.sort((a, b) => b.earnings + b.spend - (a.earnings + a.spend));
      return { ...store, totals: sumTotals(store.apps) };
    });
    // Known stores first, by activity; the unknown bucket last.
    storeList.sort((a, b) =>
      Number(a.id === UNKNOWN_STORE) - Number(b.id === UNKNOWN_STORE)
      || b.totals.earnings + b.totals.spend - (a.totals.earnings + a.totals.spend));

    return {
      startDate,
      endDate,
      currency,
      missingExchangeRates: [...missingRates],
      adsDataFrom: adsCoverage[0]?.firstDate ?? null,
      totals: sumTotals(storeList.map((store) => store.totals)),
      stores: storeList,
    };
  }

  /**
   * Stores of one Google Ads account, each with the IDs of its App campaigns,
   * for filtering the campaign list. Campaigns without an app are left out.
   */
  async getCampaignStores(customerId: string) {
    const rows: { campaignId: string; appId: string; developerId: string | null; developerName: string | null }[] =
      await this.dataSource.query(
        `SELECT c.google_campaign_id AS "campaignId", c.app_id AS "appId",
                l.developer_id AS "developerId", l.developer_name AS "developerName"
         FROM campaigns c
         JOIN google_ads_accounts ga ON ga.id = c.account_id
         LEFT JOIN store_listings l ON l.app_store_id = c.app_id
         WHERE ga.customer_id = $1 AND c.app_id IS NOT NULL AND c.app_id <> ''`,
        [customerId],
      );
    const stores = new Map<string, { id: string; name: string; campaignIds: string[]; appIds: Set<string> }>();
    for (const row of rows) {
      const id = row.developerId ?? UNKNOWN_STORE;
      const store = stores.get(id) ?? {
        id,
        name: row.developerName ?? 'Chưa xác định store',
        campaignIds: [],
        appIds: new Set<string>(),
      };
      store.campaignIds.push(String(row.campaignId));
      store.appIds.add(row.appId);
      stores.set(id, store);
    }
    const list = [...stores.values()].map(({ appIds, ...store }) => ({ ...store, appCount: appIds.size }));
    list.sort((a, b) =>
      Number(a.id === UNKNOWN_STORE) - Number(b.id === UNKNOWN_STORE)
      || b.campaignIds.length - a.campaignIds.length
      || a.name.localeCompare(b.name));
    return { customerId, stores: list };
  }

  private campaignRows(customerIds: string[], startDate: string, endDate: string): Promise<CampaignRow[]> {
    // Removed campaigns are kept only when they spent in the range.
    return this.dataSource.query(
      `SELECT c.app_id AS "appId", ga.customer_id AS "customerId", ga.display_name AS "accountName",
              ga.currency_code AS "currencyCode", c.google_campaign_id AS "campaignId", c.name, c.status,
              COALESCE(SUM(m.cost_micros), 0) AS "costMicros",
              COALESCE(SUM(m.conversions), 0) AS "conversions",
              COALESCE(SUM(m.clicks), 0) AS "clicks",
              COALESCE(SUM(m.impressions), 0) AS "impressions"
       FROM campaigns c
       JOIN google_ads_accounts ga ON ga.id = c.account_id
       LEFT JOIN campaign_daily_metrics m
         ON m.campaign_id = c.id AND m.metric_date BETWEEN $2 AND $3
       WHERE ga.customer_id = ANY($1) AND c.app_id IS NOT NULL AND c.app_id <> ''
       GROUP BY c.id, ga.customer_id, ga.display_name, ga.currency_code
       HAVING c.status <> 'REMOVED' OR COALESCE(SUM(m.cost_micros), 0) > 0`,
      [customerIds, startDate, endDate],
    );
  }

  private admobRows(startDate: string, endDate: string): Promise<AdmobRow[]> {
    return this.dataSource.query(
      `SELECT a.app_store_id AS "appStoreId", MAX(a.display_name) AS "appName", MAX(a.platform) AS "platform",
              MAX(a.icon_url) AS "iconUrl", acc.currency_code AS "currencyCode",
              COALESCE(SUM(m.estimated_earnings_micros), 0) AS "earningsMicros",
              COALESCE(SUM(m.impressions), 0) AS "impressions",
              COALESCE(SUM(m.ad_requests), 0) AS "adRequests"
       FROM admob_apps a
       JOIN admob_accounts acc ON acc.id = a.account_id
       LEFT JOIN admob_daily_metrics m
         ON m.account_id = a.account_id AND m.app_id = a.app_id AND m.metric_date BETWEEN $1 AND $2
       WHERE a.app_store_id IS NOT NULL AND a.app_store_id <> ''
       GROUP BY a.app_store_id, acc.currency_code`,
      [startDate, endDate],
    );
  }
}
