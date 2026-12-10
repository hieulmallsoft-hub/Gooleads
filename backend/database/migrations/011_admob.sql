CREATE TABLE IF NOT EXISTS admob_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  publisher_id VARCHAR(64) NOT NULL UNIQUE,
  display_name VARCHAR(200),
  currency_code VARCHAR(3),
  reporting_time_zone VARCHAR(100),
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  last_sync_status VARCHAR(30),
  last_sync_error TEXT,
  last_sync_started_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admob_apps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES admob_accounts(id) ON DELETE CASCADE,
  app_id VARCHAR(100) NOT NULL,
  platform VARCHAR(20),
  display_name VARCHAR(300),
  app_store_id VARCHAR(300),
  approval_state VARCHAR(50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, app_id)
);

-- app_store_id is the package name / App Store ID; Google Ads app campaigns
-- expose the same value in campaign.app_campaign_setting.app_id.
CREATE INDEX IF NOT EXISTS idx_admob_apps_store_id
  ON admob_apps (app_store_id)
  WHERE app_store_id IS NOT NULL;

-- One row per account, day (in the account's reporting time zone), app and country.
-- country_code 'ZZ' means AdMob returned no country.
CREATE TABLE IF NOT EXISTS admob_daily_metrics (
  account_id UUID NOT NULL REFERENCES admob_accounts(id) ON DELETE CASCADE,
  metric_date DATE NOT NULL,
  app_id VARCHAR(100) NOT NULL,
  country_code VARCHAR(8) NOT NULL,
  ad_requests BIGINT NOT NULL DEFAULT 0,
  matched_requests BIGINT NOT NULL DEFAULT 0,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  estimated_earnings_micros BIGINT NOT NULL DEFAULT 0,
  currency_code VARCHAR(3),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, metric_date, app_id, country_code)
);

CREATE INDEX IF NOT EXISTS idx_admob_daily_metrics_app_date
  ON admob_daily_metrics (account_id, app_id, metric_date);
