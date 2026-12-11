import { Module } from '@nestjs/common';
import { AdmobApiService } from './admob-api.service';
import { AdmobController } from './admob.controller';
import { AdmobPeriodicSyncService } from './admob-periodic-sync.service';
import { AdmobReportService } from './admob-report.service';
import { AdmobSyncService } from './admob-sync.service';
import { StoreListingService } from './store-listing.service';
import { StoresService } from './stores.service';

@Module({
  controllers: [AdmobController],
  providers: [
    AdmobApiService,
    AdmobSyncService,
    AdmobReportService,
    AdmobPeriodicSyncService,
    StoreListingService,
    StoresService,
  ],
  exports: [AdmobApiService, AdmobSyncService, AdmobReportService],
})
export class AdmobModule {}
