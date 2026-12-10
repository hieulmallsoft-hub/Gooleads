import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'admob_daily_metrics' })
export class AdmobDailyMetricEntity {
  @PrimaryColumn({ name: 'account_id', type: 'uuid' })
  accountId!: string;

  @PrimaryColumn({ name: 'metric_date', type: 'date' })
  metricDate!: string;

  @PrimaryColumn({ name: 'app_id', type: 'varchar', length: 100 })
  appId!: string;

  @PrimaryColumn({ name: 'country_code', type: 'varchar', length: 8 })
  countryCode!: string;

  @Column({ name: 'ad_requests', type: 'bigint', default: 0 })
  adRequests!: string;

  @Column({ name: 'matched_requests', type: 'bigint', default: 0 })
  matchedRequests!: string;

  @Column({ type: 'bigint', default: 0 })
  impressions!: string;

  @Column({ type: 'bigint', default: 0 })
  clicks!: string;

  @Column({ name: 'estimated_earnings_micros', type: 'bigint', default: 0 })
  estimatedEarningsMicros!: string;

  @Column({ name: 'currency_code', type: 'varchar', length: 3, nullable: true })
  currencyCode!: string | null;

  @Column({ name: 'synced_at', type: 'timestamptz' })
  syncedAt!: Date;
}
