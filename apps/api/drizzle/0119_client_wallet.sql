-- Часть расчёта из ранее внесённых средств клиента. Не включается в движение денег.
ALTER TABLE sale_deals ADD COLUMN IF NOT EXISTS deposit_spent integer NOT NULL DEFAULT 0 CHECK (deposit_spent >= 0);
ALTER TABLE buyout_payments ADD COLUMN IF NOT EXISTS deposit_spent integer NOT NULL DEFAULT 0 CHECK (deposit_spent >= 0);
ALTER TABLE service_order_payments ADD COLUMN IF NOT EXISTS deposit_spent integer NOT NULL DEFAULT 0 CHECK (deposit_spent >= 0);
ALTER TABLE debtor_payments ADD COLUMN IF NOT EXISTS deposit_spent integer NOT NULL DEFAULT 0 CHECK (deposit_spent >= 0);
