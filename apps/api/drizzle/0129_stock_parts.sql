CREATE TABLE IF NOT EXISTS stock_parts (
  id serial PRIMARY KEY,
  name text NOT NULL,
  sku text NOT NULL,
  sku_key text UNIQUE NOT NULL,
  quantity integer NOT NULL CHECK (quantity >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stock_moves (
  id bigserial PRIMARY KEY,
  actor bigint NOT NULL REFERENCES users(id),
  token uuid NOT NULL,
  payload jsonb NOT NULL,
  part integer NOT NULL REFERENCES stock_parts(id),
  kind text NOT NULL CHECK (kind IN ('create','receive','issue','return')),
  amount integer NOT NULL CHECK (amount > 0),
  balance integer NOT NULL CHECK (balance >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (actor, token)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stock_moves_actor_part ON stock_moves(actor, part, id);
