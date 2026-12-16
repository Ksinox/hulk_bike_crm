-- Не переносим старые платежи повторно. Оплата из дела уже отражена в его квитанции.
ALTER TABLE buyout_payments ADD COLUMN IF NOT EXISTS direct_receipt boolean NOT NULL DEFAULT false;
--> statement-breakpoint
INSERT INTO finance_categories (kind, name, sort_order, system_key)
VALUES ('income', 'Аренда с выкупом', 32, 'buyout') ON CONFLICT (system_key) DO NOTHING;
