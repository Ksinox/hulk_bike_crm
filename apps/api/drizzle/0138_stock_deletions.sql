CREATE TABLE IF NOT EXISTS stock_deletions(
  id bigserial PRIMARY KEY, part bigint NOT NULL REFERENCES stock_parts(id),
  author bigint NOT NULL REFERENCES users(id), reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  created timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK(status IN ('waiting','deleted','rejected','restored')),
  balances jsonb, decided timestamptz, director bigint REFERENCES users(id),
  restored timestamptz, restored_by bigint REFERENCES users(id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS stock_deletions_open ON stock_deletions(part) WHERE status IN ('waiting','deleted');
--> statement-breakpoint
-- Zero stock is a valid archive/restore event. Do not invent a unit for the journal.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='stock_moves'::regclass AND conname='stock_move_event_amount') THEN
   ALTER TABLE stock_moves DROP CONSTRAINT IF EXISTS stock_moves_amount_check;
   ALTER TABLE stock_moves ADD CONSTRAINT stock_move_event_amount CHECK(amount>0 OR
      (amount=0 AND coalesce((kind='doc_out' AND payload->>'action'='delete_part') OR
        (kind='doc_in' AND payload->>'action'='restore_part'),false)));
 END IF;
END $$;
