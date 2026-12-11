-- Package name (Android) or App Store ID (iOS) promoted by an App campaign,
-- from campaign.app_campaign_setting.app_id. NULL for non-app campaigns.
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS app_id VARCHAR(300);

CREATE INDEX IF NOT EXISTS idx_campaigns_app_id
  ON campaigns (app_id)
  WHERE app_id IS NOT NULL;

-- Public store listing per app, read from Google Play / Apple. A "store" in the UI
-- is a developer account: apps are grouped by developer_id.
CREATE TABLE IF NOT EXISTS store_listings (
  app_store_id VARCHAR(300) PRIMARY KEY,
  platform VARCHAR(20),
  title VARCHAR(300),
  developer_id VARCHAR(300),
  developer_name VARCHAR(300),
  icon_url TEXT,
  checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_store_listings_developer
  ON store_listings (developer_id);
