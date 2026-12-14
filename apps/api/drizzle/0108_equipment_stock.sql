ALTER TABLE equipment_items ADD COLUMN IF NOT EXISTS stock_total integer CHECK (stock_total >= 0);
--> statement-breakpoint
-- Один источник данных для каталога и проверки выдачи, включая старые комплекты без itemId.
CREATE OR REPLACE FUNCTION hb_kit(data jsonb, names text[]) RETURNS SETOF jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_array_elements(CASE WHEN jsonb_typeof(data) = 'array' AND data <> '[]'::jsonb
    THEN data ELSE to_jsonb(coalesce(names, ARRAY[]::text[])) END)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION hb_issued(model bigint, title text) RETURNS integer
LANGUAGE sql VOLATILE AS $$
  SELECT count(*)::integer FROM rentals r
  CROSS JOIN LATERAL hb_kit(r.equipment_json, r.equipment) AS kit(item)
  WHERE r.status = 'active' AND r.archived_at IS NULL
  AND CASE WHEN item->>'itemId' IS NOT NULL THEN item->>'itemId' = model::text
    ELSE lower(trim(coalesce(item->>'name', item#>>'{}'))) = lower(trim(title)) END
$$;
--> statement-breakpoint
-- Блокировки берутся в порядке id. После ожидания VOLATILE-функция видит результат другой выдачи.
CREATE OR REPLACE FUNCTION hb_check_kit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m record; used integer;
BEGIN
  IF NEW.status <> 'active' OR NEW.archived_at IS NOT NULL THEN RETURN NULL; END IF;
  FOR m IN SELECT id, name, stock_total FROM equipment_items e WHERE EXISTS (
    SELECT 1 FROM hb_kit(NEW.equipment_json, NEW.equipment) AS kit(item)
    WHERE item->>'itemId' = e.id::text OR
      lower(trim(coalesce(item->>'name', item#>>'{}'))) = lower(trim(e.name))
  ) ORDER BY id FOR UPDATE LOOP
    IF m.stock_total IS NOT NULL THEN
      used := hb_issued(m.id, m.name);
      IF used > m.stock_total THEN
        RAISE EXCEPTION 'Нет свободной экипировки «%». Всего % шт. Обновите комплект.', m.name, m.stock_total USING ERRCODE = 'HB001';
      END IF;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM hb_kit(NEW.equipment_json, NEW.equipment) AS kit(item)
    WHERE item->>'itemId' IS NOT NULL AND NOT EXISTS
      (SELECT FROM equipment_items e WHERE e.id::text = item->>'itemId'))
  THEN RAISE EXCEPTION 'Модель экипировки удалена. Обновите комплект.' USING ERRCODE = 'HB001'; END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER hb_kit_guard AFTER INSERT OR UPDATE OF status, archived_at, equipment_json, equipment
  ON rentals FOR EACH ROW EXECUTE FUNCTION hb_check_kit();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION hb_check_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE used integer;
BEGIN
  IF TG_OP <> 'INSERT' AND (TG_OP = 'DELETE' OR OLD.name IS DISTINCT FROM NEW.name) AND hb_issued(OLD.id, OLD.name) > 0 THEN
    RAISE EXCEPTION 'Экипировка выдана. Дождитесь возврата перед удалением или переименованием.' USING ERRCODE = 'HB001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NEW.stock_total IS NOT NULL THEN
    used := hb_issued(NEW.id, NEW.name);
    IF used > NEW.stock_total THEN
      RAISE EXCEPTION 'У клиентов уже % шт. Укажите общий запас с учётом выданных предметов.', used USING ERRCODE = 'HB001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER hb_revision_guard BEFORE INSERT OR DELETE OR UPDATE OF stock_total, name
  ON equipment_items FOR EACH ROW EXECUTE FUNCTION hb_check_revision();
