-- Снимок перерасчёта хранится отдельно от условий подписанного договора.
ALTER TABLE buyout_deals ADD COLUMN IF NOT EXISTS early_settlement jsonb;
