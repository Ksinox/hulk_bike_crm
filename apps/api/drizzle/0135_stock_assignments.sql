-- Stock assignments do not affect CRM payroll mechanics.
ALTER TABLE stock_locations ADD COLUMN IF NOT EXISTS avatar smallint CHECK (avatar BETWEEN 3 AND 5);
--> statement-breakpoint
ALTER TABLE repair_jobs ADD COLUMN IF NOT EXISTS stock_assignee bigint REFERENCES users(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS stock_assignee bigint REFERENCES users(id) ON DELETE SET NULL;
