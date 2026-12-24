-- Акты выкупа не относятся к прокатным арендам. Каждая версия хранит основание и оба состояния.
CREATE TABLE IF NOT EXISTS buyout_revisions (
  id bigserial PRIMARY KEY,
  deal_id bigint NOT NULL REFERENCES buyout_deals(id) ON DELETE RESTRICT,
  user_id bigint NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  entry jsonb,
  before_state jsonb NOT NULL,
  after_state jsonb NOT NULL,
  reversed_at timestamptz,
  reversed_by bigint REFERENCES users(id),
  reversal_reason text
);
CREATE INDEX IF NOT EXISTS buyout_revisions_deal ON buyout_revisions(deal_id, id);
ALTER TABLE buyout_deals ADD COLUMN IF NOT EXISTS extra_charges integer NOT NULL DEFAULT 0;
