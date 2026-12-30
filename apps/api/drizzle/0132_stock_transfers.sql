-- The one common workshop is an ordinary balance location with a protected purpose.
ALTER TABLE stock_locations ADD COLUMN IF NOT EXISTS workshop boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS stock_one_workshop ON stock_locations(workshop) WHERE workshop;
--> statement-breakpoint
DO $workshop$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM stock_locations WHERE workshop) THEN
   IF EXISTS(SELECT 1 FROM stock_locations WHERE lower(btrim(name))=lower('Мастерская')) THEN
     RAISE EXCEPTION 'Existing workshop requires explicit mapping';
   END IF;
   INSERT INTO stock_locations(name,color,workshop) VALUES ('Мастерская','#008573',true);
 END IF;
END $workshop$;
--> statement-breakpoint
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS other_location_id integer REFERENCES stock_locations(id);
--> statement-breakpoint
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS pair_id uuid;
--> statement-breakpoint
DO $moves$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='stock_moves'::regclass AND conname='stock_paired_kind') THEN
   ALTER TABLE stock_moves DROP CONSTRAINT IF EXISTS stock_moves_kind_check;
   ALTER TABLE stock_moves ADD CONSTRAINT stock_paired_kind CHECK (
    (kind IN ('create','receive','issue','return') AND pair_id IS NULL AND other_location_id IS NULL)
    OR (kind IN ('transfer_out','transfer_in','workshop_in','workshop_out','issue','return')
      AND pair_id IS NOT NULL AND other_location_id IS NOT NULL AND location_id<>other_location_id)
   );
 END IF;
END $moves$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS stock_pair_location ON stock_moves(pair_id,location_id) WHERE pair_id IS NOT NULL;
