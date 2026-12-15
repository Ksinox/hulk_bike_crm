-- Единственная служебная категория. Источником суммы остаётся sale_deals.
ALTER TABLE finance_categories ADD COLUMN IF NOT EXISTS system_key text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS finance_categories_system_key ON finance_categories(system_key);
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM finance_categories WHERE system_key = 'sale') THEN
    UPDATE finance_categories SET system_key = 'sale'
    WHERE id = (
      SELECT id FROM finance_categories
      WHERE kind = 'income' AND archived_at IS NULL
        AND lower(regexp_replace(trim(name), '[[:space:]]+', ' ', 'g')) = 'продажа техники'
      ORDER BY id LIMIT 1
    );
    IF NOT FOUND THEN
      INSERT INTO finance_categories (kind, name, sort_order, system_key)
        VALUES ('income', 'Продажа техники', 30, 'sale');
    END IF;
  END IF;
END $$;
