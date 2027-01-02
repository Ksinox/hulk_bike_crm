-- У стороннего заказа и ремонта парка независимые номера.
ALTER TABLE stock_workshop_lines ADD COLUMN IF NOT EXISTS service bigint REFERENCES service_orders(id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stock_workshop_service ON stock_workshop_lines(service) WHERE service IS NOT NULL;
--> statement-breakpoint
ALTER TABLE repair_progress ADD COLUMN IF NOT EXISTS stock_token uuid;
--> statement-breakpoint
ALTER TABLE repair_progress ADD COLUMN IF NOT EXISTS stock_price_id bigint;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS repair_progress_stock_token ON repair_progress(stock_token) WHERE stock_token IS NOT NULL;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN IF NOT EXISTS stock_icon text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stock_part_requests (
  id bigserial PRIMARY KEY,
  employee bigint NOT NULL REFERENCES users(id), token uuid NOT NULL,
  job bigint REFERENCES repair_jobs(id), service bigint REFERENCES service_orders(id),
  part bigint NOT NULL REFERENCES stock_parts(id), amount integer NOT NULL CHECK(amount BETWEEN 1 AND 100000),
  created timestamptz NOT NULL DEFAULT now(),
  decided timestamptz, decision_by bigint REFERENCES users(id),
  movement bigint UNIQUE REFERENCES stock_workshop_lines(movement),
  preview_director bigint REFERENCES users(id),
  CHECK (num_nonnulls(job,service)=1),
  UNIQUE (employee,token)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS stock_part_requests_pending
ON stock_part_requests (employee,coalesce(job,0),coalesce(service,0),part) WHERE decided IS NULL;
