ALTER TABLE sale_managers ADD COLUMN IF NOT EXISTS motivation jsonb;
ALTER TABLE sale_deals
  ADD COLUMN IF NOT EXISTS urgent boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS urgent_cost integer,
  ADD COLUMN IF NOT EXISTS investments jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS motivation_snapshot jsonb;
