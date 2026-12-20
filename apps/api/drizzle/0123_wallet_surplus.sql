-- Срок есть только у новых излишков. Предоплаты и прежние деньги сюда не переносятся.
CREATE TABLE IF NOT EXISTS wallet_surplus (
  id bigserial PRIMARY KEY,
  client_id bigint NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  rental_id bigint NOT NULL,
  source text NOT NULL CHECK (source IN ('surplus','period','swap')),
  amount integer NOT NULL CHECK (amount>0),
  remaining integer NOT NULL CHECK (remaining BETWEEN 0 AND amount),
  credited_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  expired integer NOT NULL DEFAULT 0 CHECK (expired BETWEEN 0 AND amount)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS wallet_surplus_due ON wallet_surplus(expires_at,client_id) WHERE remaining>0;
--> statement-breakpoint
-- Единый порядок расходования во всех модулях. Строка клиента уже заблокирована.
CREATE OR REPLACE FUNCTION consume_wallet_surplus() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  due integer := OLD.deposit_balance - NEW.deposit_balance;
  lot record;
  part integer;
  purpose text := coalesce(current_setting('crm.wallet_debit',true),'');
BEGIN
  IF NEW.deposit_balance<0 THEN RAISE EXCEPTION 'Недостаточно средств на депозите'; END IF;
  FOR lot IN SELECT id,remaining,expires_at FROM wallet_surplus
    WHERE client_id=NEW.id AND remaining>0 AND (purpose IN ('','expiry') OR id::text=purpose)
    ORDER BY expires_at,id FOR UPDATE
  LOOP
    IF purpose<>'expiry' AND lot.expires_at<=clock_timestamp() THEN
      RAISE EXCEPTION 'Срок излишка истёк. Обновите остаток.';
    END IF;
    part := least(lot.remaining,due);
    UPDATE wallet_surplus SET remaining=remaining-part,
      expired=expired+CASE WHEN purpose='expiry' THEN part ELSE 0 END WHERE id=lot.id;
    due := due-part;
    EXIT WHEN due=0;
  END LOOP;
  IF purpose<>'' AND due<>0 THEN RAISE EXCEPTION 'Остаток излишка изменился'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER wallet_surplus_debit BEFORE UPDATE OF deposit_balance ON clients
FOR EACH ROW WHEN (NEW.deposit_balance < OLD.deposit_balance) EXECUTE FUNCTION consume_wallet_surplus();
