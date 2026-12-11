import { Column, Entity, Index } from 'typeorm';
import { UuidTimestampEntity } from './base.entity';

@Entity({ name: 'admob_apps' })
@Index(['accountId', 'appId'], { unique: true })
export class AdmobAppEntity extends UuidTimestampEntity {
  @Column({ name: 'account_id', type: 'uuid' })
  accountId!: string;

  @Column({ name: 'app_id', type: 'varchar', length: 100 })
  appId!: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  platform!: string | null;

  @Column({ name: 'display_name', type: 'varchar', length: 300, nullable: true })
  displayName!: string | null;

  @Column({ name: 'app_store_id', type: 'varchar', length: 300, nullable: true })
  appStoreId!: string | null;

  @Column({ name: 'approval_state', type: 'varchar', length: 50, nullable: true })
  approvalState!: string | null;

  @Column({ name: 'icon_url', type: 'text', nullable: true })
  iconUrl!: string | null;

  @Column({ name: 'icon_checked_at', type: 'timestamptz', nullable: true })
  iconCheckedAt!: Date | null;
}
