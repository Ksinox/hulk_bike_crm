ALTER TABLE sale_deals ADD COLUMN IF NOT EXISTS manual_buyer boolean NOT NULL DEFAULT false;
