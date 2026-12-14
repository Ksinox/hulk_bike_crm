-- При запуске API все файлы выполняются повторно. Перенос старых заметок
-- нужен только в момент создания таблицы. В дальнейшем rentals.note также
-- содержит служебные записи о замене скутера, которые не нужно прикреплять.
DO $initial_stickers$
BEGIN
  IF to_regclass('note_stickers') IS NOT NULL THEN
    RETURN;
  END IF;

  CREATE TABLE "note_stickers" (
    "id" bigserial PRIMARY KEY NOT NULL,
    "entity" text NOT NULL,
    "entity_id" bigint NOT NULL,
    "kind" text DEFAULT 'note' NOT NULL,
    "text" text NOT NULL,
    "color" text DEFAULT 'yellow' NOT NULL,
    "created_by_user_id" bigint,
    "created_by_name" text,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "dismissed_at" timestamp with time zone,
    "dismissed_by_name" text
  );

  INSERT INTO "note_stickers" ("entity","entity_id","kind","text","color","created_by_name","created_at")
  SELECT 'rental', r."id", 'note', r."note", 'yellow', 'система', now()
  FROM "rentals" r
  WHERE r."note" IS NOT NULL AND length(trim(r."note")) > 0;
END $initial_stickers$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "note_stickers" ADD CONSTRAINT "note_stickers_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_stickers_entity_idx" ON "note_stickers" ("entity","entity_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_stickers_active_idx" ON "note_stickers" ("dismissed_at");
