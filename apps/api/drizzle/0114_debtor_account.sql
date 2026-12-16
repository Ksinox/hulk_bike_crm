-- Один приём денег может покрывать несколько оснований одного клиента.
ALTER TABLE debtor_payments ADD COLUMN IF NOT EXISTS receipt_id text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS debtor_receipt_id text;
ALTER TABLE debtor_calls ADD COLUMN IF NOT EXISTS promised_amount integer;
ALTER TABLE debtor_calls ADD COLUMN IF NOT EXISTS follow_up_at timestamptz;
ALTER TABLE debtors ADD COLUMN IF NOT EXISTS assigned_user_id bigint REFERENCES users(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS debtor_receipt_part ON debtor_payments(receipt_id, debtor_id) WHERE receipt_id IS NOT NULL;
--> statement-breakpoint
INSERT INTO finance_categories (kind, name, sort_order, system_key)
VALUES ('income', 'Погашение долгов', 31, 'debtor')
ON CONFLICT (system_key) DO NOTHING;
