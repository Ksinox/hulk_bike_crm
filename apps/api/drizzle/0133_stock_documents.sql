-- Расширенные поля, документы и ссылки на основные справочники. Остатки всегда читаются из CRM.
CREATE TABLE IF NOT EXISTS stock_desk (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL DEFAULT 0,
  body jsonb NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
INSERT INTO stock_desk DEFAULT VALUES ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stock_desk_commits (
  token uuid PRIMARY KEY,
  employee bigint NOT NULL REFERENCES users(id),
  digest text NOT NULL,
  revision integer NOT NULL UNIQUE,
  committed_at timestamptz NOT NULL DEFAULT now(),
  summary jsonb NOT NULL
);
--> statement-breakpoint
DO $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='stock_moves'::regclass AND conname='stock_paired_kind' AND pg_get_constraintdef(oid) LIKE '%doc_out%') THEN
   ALTER TABLE stock_moves DROP CONSTRAINT IF EXISTS stock_paired_kind;
   ALTER TABLE stock_moves DROP CONSTRAINT IF EXISTS stock_document_kind;
   ALTER TABLE stock_moves ADD CONSTRAINT stock_paired_kind CHECK (
    (kind IN ('create','receive','issue','return','doc_in','doc_out') AND pair_id IS NULL AND other_location_id IS NULL)
    OR (kind IN ('transfer_out','transfer_in','workshop_in','workshop_out','issue','return')
      AND pair_id IS NOT NULL AND other_location_id IS NOT NULL AND location_id<>other_location_id)
   );
 END IF;
END $guard$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stock_aliases (
 code text PRIMARY KEY, part integer NOT NULL REFERENCES stock_parts(id)
);
