-- Снимок обращения до приёмки. Не меняет договор или состояние техники.
CREATE TABLE IF NOT EXISTS stock_rental_requests (
  id bigserial PRIMARY KEY,
  token uuid UNIQUE NOT NULL,
  rental_id bigint NOT NULL REFERENCES rentals(id) ON DELETE RESTRICT,
  scooter_id bigint NOT NULL REFERENCES scooters(id) ON DELETE RESTRICT,
  client_id bigint NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  vehicle text NOT NULL,
  slot integer,
  complaint text NOT NULL CHECK (char_length(btrim(complaint)) BETWEEN 1 AND 2000),
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  opened timestamptz NOT NULL DEFAULT now(),
  stock_assignee bigint REFERENCES users(id) ON DELETE SET NULL,
  job_id bigint UNIQUE REFERENCES repair_jobs(id) ON DELETE RESTRICT,
  received_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS stock_pending_per_rental_scooter
  ON stock_rental_requests(rental_id,scooter_id) WHERE job_id IS NULL;
