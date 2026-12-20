-- Остатки прошлых периодов не переоцениваются. У ручного взноса может не быть аренды.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='wallet_surplus'::regclass
    AND conname='wallet_credit_source_check') THEN
    ALTER TABLE wallet_surplus DROP CONSTRAINT IF EXISTS wallet_surplus_source_check,
      ALTER COLUMN rental_id DROP NOT NULL,
      ADD CONSTRAINT wallet_credit_source_check CHECK (source IN ('surplus','period','swap','early','parking','prepayment'));
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE return_inspections ADD COLUMN IF NOT EXISTS early_lot_id bigint;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS wallet_client_active ON wallet_surplus(client_id,expires_at,id) WHERE remaining>0;
