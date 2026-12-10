import { Column, Entity } from 'typeorm';
import { UuidTimestampEntity } from './base.entity';

@Entity({ name: 'admob_accounts' })
export class AdmobAccountEntity extends UuidTimestampEntity {
  @Column({ name: 'publisher_id', type: 'varchar', length: 64, unique: true })
  publisherId!: string;

  @Column({ name: 'display_name', type: 'varchar', length: 200, nullable: true })
  displayName!: string | null;

  @Column({ name: 'currency_code', type: 'varchar', length: 3, nullable: true })
  currencyCode!: string | null;

  @Column({ name: 'reporting_time_zone', type: 'varchar', length: 100, nullable: true })
  reportingTimeZone!: string | null;

  @Column({ type: 'varchar', length: 30, default: 'ACTIVE' })
  status!: string;

  @Column({ name: 'last_sync_status', type: 'varchar', length: 30, nullable: true })
  lastSyncStatus!: string | null;

  @Column({ name: 'last_sync_error', type: 'text', nullable: true })
  lastSyncError!: string | null;

  @Column({ name: 'last_sync_started_at', type: 'timestamptz', nullable: true })
  lastSyncStartedAt!: Date | null;

  @Column({ name: 'last_synced_at', type: 'timestamptz', nullable: true })
  lastSyncedAt!: Date | null;
}
