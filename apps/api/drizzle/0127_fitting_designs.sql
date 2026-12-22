CREATE TABLE IF NOT EXISTS fitting_designs (
  id text PRIMARY KEY,
  owner_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  config jsonb NOT NULL,
  thumb text NOT NULL,
  share_token text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS fitting_owner_created ON fitting_designs (owner_id, created_at DESC);
