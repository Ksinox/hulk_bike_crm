ALTER TABLE buyout_deals ADD COLUMN IF NOT EXISTS custom_tariff boolean NOT NULL DEFAULT false;
