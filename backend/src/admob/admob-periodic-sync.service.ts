import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdmobApiService } from './admob-api.service';
import { AdmobSyncService } from './admob-sync.service';

@Injectable()
export class AdmobPeriodicSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AdmobPeriodicSyncService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private warnedNotConfigured = false;
  private readonly intervalMs = duration(process.env.ADMOB_PERIODIC_SYNC_MS, 60 * 60 * 1000);

  constructor(
    private readonly dataSource: DataSource,
    private readonly api: AdmobApiService,
    private readonly syncService: AdmobSyncService,
  ) {}

  onModuleInit() {
    if (process.env.ADMOB_PERIODIC_SYNC_DISABLED === 'true') return;
    this.timer = setInterval(() => void this.runOnce(), this.intervalMs);
    this.startupTimer = setTimeout(() => void this.runOnce(), 45_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.startupTimer) clearTimeout(this.startupTimer);
    this.timer = null;
    this.startupTimer = null;
  }

  async runOnce() {
    if (this.running || !this.dataSource.isInitialized) return;
    if (!this.api.isConfigured()) {
      if (!this.warnedNotConfigured) {
        this.logger.warn(`AdMob sync skipped, missing: ${this.api.missingConfig().join(', ')}`);
        this.warnedNotConfigured = true;
      }
      return;
    }

    this.running = true;
    try {
      const accounts = await this.syncService.discoverAccounts();
      for (const account of accounts) {
        if (account.status !== 'ACTIVE' || this.syncService.isRunning(account.publisherId)) continue;
        try {
          await this.syncService.syncAccount(account.publisherId);
        } catch (error) {
          this.logger.error(
            `Periodic AdMob sync failed for ${account.publisherId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } catch (error) {
      this.logger.error(
        `AdMob account discovery failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }
}

function duration(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 60_000 ? parsed : fallback;
}
