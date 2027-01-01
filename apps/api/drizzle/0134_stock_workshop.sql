-- Existing stock_moves are immutable. Old personal issues keep their return path.
CREATE TABLE IF NOT EXISTS stock_workshop_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  mode text NOT NULL DEFAULT 'own' CHECK (mode IN ('own','staff','approval')),
  changed_by bigint REFERENCES users(id), changed_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
INSERT INTO stock_workshop_policy DEFAULT VALUES ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stock_workshop_lines (
  movement bigint PRIMARY KEY REFERENCES stock_moves(id),
  recipient bigint NOT NULL REFERENCES users(id),
  job bigint REFERENCES repair_jobs(id),
  used integer NOT NULL DEFAULT 0 CHECK(used >= 0),
  returned integer NOT NULL DEFAULT 0 CHECK(returned >= 0),
  proposed integer CHECK(proposed > 0),
  proposed_by bigint REFERENCES users(id),
  decision_by bigint REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stock_workshop_job ON stock_workshop_lines(job);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stock_workshop_receiver ON stock_workshop_lines(recipient,movement);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stock_workshop_actions (
  actor bigint NOT NULL REFERENCES users(id),
  token uuid NOT NULL,
  movement bigint NOT NULL REFERENCES stock_workshop_lines(movement),
  input jsonb NOT NULL,
  outcome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(actor,token)
);
