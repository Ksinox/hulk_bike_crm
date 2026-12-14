-- Сумма, фактически зачисленная при закрытии. Нужна для безопасной отмены.
ALTER TABLE return_inspections ADD COLUMN IF NOT EXISTS early_credit integer NOT NULL DEFAULT 0;
