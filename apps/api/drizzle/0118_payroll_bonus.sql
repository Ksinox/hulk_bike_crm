ALTER TABLE sale_managers ADD COLUMN IF NOT EXISTS motivation jsonb;
--> statement-breakpoint
ALTER TABLE sale_deals ADD COLUMN IF NOT EXISTS motivation_snapshot jsonb;
--> statement-breakpoint
-- Связь задаёт директор. Старые ведомости остаются без изменений.
ALTER TABLE finance_people ADD COLUMN IF NOT EXISTS sale_manager_id bigint;
--> statement-breakpoint
ALTER TABLE finance_payroll ADD COLUMN IF NOT EXISTS sale_manager_id bigint;
--> statement-breakpoint
ALTER TABLE finance_payroll ADD COLUMN IF NOT EXISTS bonus_approval jsonb;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS finance_people_seller_uq
  ON finance_people(sale_manager_id) WHERE archived_at IS NULL AND sale_manager_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS finance_payroll_seller_uq
  ON finance_payroll(period_key, sale_manager_id) WHERE sale_manager_id IS NOT NULL;
