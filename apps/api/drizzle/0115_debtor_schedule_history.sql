-- Распределение фактического платежа хранится вместе с ним. Старые оплаты не переоцениваем.
ALTER TABLE debtor_payments ADD COLUMN IF NOT EXISTS schedule_allocations jsonb;
