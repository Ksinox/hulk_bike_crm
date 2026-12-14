ALTER TABLE finance_categories ADD COLUMN IF NOT EXISTS monthly_budget integer CHECK (monthly_budget >= 0);
