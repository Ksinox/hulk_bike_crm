-- Read-only projection for the future CRM supplier source. No sample data or creation route.
-- Bind the source before deployment. A source id is stable even if a supplier is renamed.
CREATE TABLE IF NOT EXISTS stock_supplier_directory (
  source_id text PRIMARY KEY CHECK (length(source_id) BETWEEN 1 AND 128),
  name text NOT NULL CHECK (btrim(name)<>'')
);
--> statement-breakpoint
ALTER TABLE stock_parts ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE stock_parts ADD COLUMN IF NOT EXISTS supplier_ref text REFERENCES stock_supplier_directory(source_id);
--> statement-breakpoint
ALTER TABLE stock_parts ADD COLUMN IF NOT EXISTS detail_version integer NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stock_part_photos (
  part integer PRIMARY KEY REFERENCES stock_parts(id),
  jpeg bytea NOT NULL CHECK(octet_length(jpeg) BETWEEN 1 AND 600000)
);
