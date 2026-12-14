-- psql -X -v ON_ERROR_STOP=1 -f apps/api/tests/legacy-backfills.sql
-- Временные таблицы изолированы от рабочих данных даже при совпадении имён.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_temp;
SET LOCAL statement_timeout = '5s';
CREATE TEMP TABLE users (id bigint PRIMARY KEY);
CREATE TEMP TABLE rentals (id bigint PRIMARY KEY, note text);
CREATE TEMP TABLE payments (
  id bigint PRIMARY KEY, rental_id bigint, type text, amount integer, paid boolean
);
INSERT INTO payments VALUES (1, 10, 'rent', 1200, true), (2, 10, 'rent', 1200, false);
INSERT INTO rentals VALUES (10, 'Старая заметка'), (11, ' '), (12, NULL);
\ir ../drizzle/0035_dedup_extension_rent_placeholders.sql
\ir ../drizzle/0045_note_stickers.sql
DO $$ BEGIN
  IF (SELECT count(*) FROM note_stickers) <> 1 OR NOT EXISTS (
    SELECT FROM note_stickers WHERE entity_id = 10 AND text = 'Старая заметка'
  ) THEN RAISE EXCEPTION 'Ошибка начального переноса заметок'; END IF;
END $$;
UPDATE note_stickers SET dismissed_at = now() WHERE entity_id = 10;
INSERT INTO rentals VALUES (13, 'Заметка, которую удалят');
INSERT INTO note_stickers (entity,entity_id,text) VALUES ('rental',13,'Заметка, которую удалят');
DELETE FROM note_stickers WHERE entity_id = 13;
UPDATE rentals SET note = 'Замена скутера' WHERE id = 12;
\ir ../drizzle/0035_dedup_extension_rent_placeholders.sql
\ir ../drizzle/0045_note_stickers.sql
DO $$ BEGIN
  IF (SELECT count(*) FROM payments) <> 2 OR NOT EXISTS (
    SELECT FROM payments WHERE id = 2 AND amount = 1200 AND NOT paid
  ) THEN RAISE EXCEPTION 'Пропал долг за отдельное продление'; END IF;
  IF (SELECT count(*) FROM note_stickers) <> 1 OR EXISTS (
    SELECT FROM note_stickers WHERE dismissed_at IS NULL
  ) THEN RAISE EXCEPTION 'Неожиданное прикрепление заметки при перезапуске'; END IF;
END $$;
ROLLBACK;
