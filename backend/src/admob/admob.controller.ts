import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  Logger,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedUser } from '../modules/auth/auth.guard';
import { RequirePermissions } from '../modules/auth/permissions.decorator';
import { AdmobApiError, AdmobApiService, normalizePublisherId } from './admob-api.service';
import { daysBetween, isIsoDate } from './admob-report';
import { AdmobReportService, type AdmobGroupBy } from './admob-report.service';
import { AdmobSyncService } from './admob-sync.service';
import { StoreListingService } from './store-listing.service';
import { CampaignAccessService } from '../modules/auth/campaign-access.service';
import { StoresService } from './stores.service';

const GROUP_BY = new Set<AdmobGroupBy>(['date', 'app', 'country', 'app_date']);
const MAX_SYNC_DAYS = 400;

type SyncBody = { publisherId?: string; startDate?: string; endDate?: string };

@UseGuards(AuthGuard)
@RequirePermissions('ads.view')
@Controller('admob')
export class AdmobController {
  private readonly logger = new Logger(AdmobController.name);

  constructor(
    private readonly api: AdmobApiService,
    private readonly syncService: AdmobSyncService,
    private readonly reportService: AdmobReportService,
    private readonly storesService: StoresService,
    private readonly storeListings: StoreListingService,
    private readonly campaignAccess: CampaignAccessService,
  ) {}

  @Get('status')
  async status() {
    return {
      configured: this.api.isConfigured(),
      missingConfig: this.api.missingConfig(),
      accounts: await this.reportService.listAccounts(),
    };
  }

  @Get('accounts')
  async accounts() {
    return { accounts: await this.reportService.listAccounts() };
  }

  /** Re-read the publisher accounts the refresh token can access. */
  @Post('accounts/discover')
  @RequirePermissions('accounts.manage')
  async discover() {
    this.assertConfigured();
    try {
      await this.syncService.discoverAccounts();
    } catch (error) {
      throw toHttpError(error);
    }
    return { accounts: await this.reportService.listAccounts() };
  }

  /**
   * Start a sync in the background; poll GET /admob/status for lastSyncStatus.
   * Without publisherId every account is synced.
   */
  @Post('sync')
  @RequirePermissions('accounts.manage')
  async sync(@Body() body: SyncBody = {}) {
    this.assertConfigured();
    const range = normalizeSyncRange(body.startDate, body.endDate);

    let publisherIds: string[];
    try {
      publisherIds = body.publisherId?.trim()
        ? [normalizePublisherId(body.publisherId)]
        : (await this.syncService.discoverAccounts()).map((account) => account.publisherId);
    } catch (error) {
      throw toHttpError(error);
    }

    const started: string[] = [];
    const skipped: string[] = [];
    for (const publisherId of publisherIds) {
      if (this.syncService.isRunning(publisherId)) {
        skipped.push(publisherId);
        continue;
      }
      started.push(publisherId);
      void this.syncService.syncAccount(publisherId, range).catch((error) => {
        this.logger.error(
          `AdMob sync failed for ${publisherId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }
    return { started, skipped, ...range };
  }

  @Get('apps')
  async apps(@Query('publisherId') publisherId: string | undefined) {
    return { apps: await this.reportService.listApps(requirePublisherId(publisherId)) };
  }

  /**
   * Aggregated AdMob metrics from the local database.
   * groupBy: date | app | country | app_date (default app).
   */
  @Get('report')
  async report(
    @Query('publisherId') publisherId: string | undefined,
    @Query('startDate') startDate: string | undefined,
    @Query('endDate') endDate: string | undefined,
    @Query('groupBy') groupBy = 'app',
    @Query('appId') appId?: string,
    @Query('countryCode') countryCode?: string,
  ) {
    if (!startDate || !endDate || !isIsoDate(startDate) || !isIsoDate(endDate)) {
      throw new BadRequestException('startDate và endDate phải có dạng YYYY-MM-DD');
    }
    if (daysBetween(startDate, endDate) < 0) {
      throw new BadRequestException('startDate phải trước hoặc bằng endDate');
    }
    if (!GROUP_BY.has(groupBy as AdmobGroupBy)) {
      throw new BadRequestException(`groupBy phải là một trong: ${[...GROUP_BY].join(', ')}`);
    }
    if (countryCode && !/^[A-Za-z]{2}$/.test(countryCode)) {
      throw new BadRequestException('countryCode phải là mã quốc gia 2 ký tự');
    }
    return this.reportService.getReport({
      publisherId: requirePublisherId(publisherId),
      startDate,
      endDate,
      groupBy: groupBy as AdmobGroupBy,
      appId: appId?.trim() || undefined,
      countryCode: countryCode?.trim() || undefined,
    });
  }

  /**
   * Per store (Google Play / App Store developer account): each app's Google Ads
   * App campaigns and AdMob earnings, with profit in one currency.
   */
  @Get('stores')
  async stores(
    @Query('startDate') startDate: string | undefined,
    @Query('endDate') endDate: string | undefined,
    @Req() request: { user: AuthenticatedUser },
  ) {
    if (!startDate || !endDate || !isIsoDate(startDate) || !isIsoDate(endDate)) {
      throw new BadRequestException('startDate và endDate phải có dạng YYYY-MM-DD');
    }
    if (daysBetween(startDate, endDate) < 0) {
      throw new BadRequestException('startDate phải trước hoặc bằng endDate');
    }
    const result = await this.storesService.getStores(request.user, startDate, endDate);
    // Apps without a known developer yet: look them up in the background.
    if (result.stores.some((store) => store.id === 'unknown')) {
      void this.storeListings.refreshDue().catch((error: unknown) => {
        this.logger.warn(`Store listing refresh failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    return result;
  }

  /** Stores of one Google Ads account with their campaign IDs (campaign list filter). */
  @Get('stores/campaigns')
  async campaignStores(
    @Query('customerId') customerId: string | undefined,
    @Req() request: { user: AuthenticatedUser },
  ) {
    const normalized = (customerId ?? '').replace(/\D/g, '');
    if (!normalized) throw new BadRequestException('Thiếu customerId');
    this.campaignAccess.assertCanViewCustomer(request.user, normalized);
    return this.storesService.getCampaignStores(normalized);
  }

  private assertConfigured() {
    if (!this.api.isConfigured()) {
      throw new ServiceUnavailableException(
        `AdMob chưa được cấu hình. Thiếu: ${this.api.missingConfig().join(', ')}`,
      );
    }
  }
}

function requirePublisherId(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) throw new BadRequestException('Thiếu publisherId');
  const normalized = normalizePublisherId(trimmed);
  if (!/^pub-\d{6,20}$/.test(normalized)) {
    throw new BadRequestException('publisherId phải có dạng pub-XXXXXXXXXXXXXXXX');
  }
  return normalized;
}

function normalizeSyncRange(startDate?: string, endDate?: string) {
  if (!startDate && !endDate) return {};
  if (!startDate || !endDate || !isIsoDate(startDate) || !isIsoDate(endDate)) {
    throw new BadRequestException('Cần cả startDate và endDate dạng YYYY-MM-DD');
  }
  const days = daysBetween(startDate, endDate);
  if (days < 0) throw new BadRequestException('startDate phải trước hoặc bằng endDate');
  if (days >= MAX_SYNC_DAYS) {
    throw new BadRequestException(`Mỗi lần đồng bộ tối đa ${MAX_SYNC_DAYS} ngày`);
  }
  return { startDate, endDate };
}

function toHttpError(error: unknown) {
  if (error instanceof HttpException) return error;
  if (error instanceof AdmobApiError) {
    const status = error.status === 401 || error.status === 403 ? 502 : error.status >= 500 ? 502 : error.status;
    return new HttpException(error.message, status);
  }
  return new HttpException(error instanceof Error ? error.message : String(error), 500);
}
