-- Отдельная запись не раскрывает адрес проживания в списках клиентов и сделок.
-- NULL в существующей записи означает, что старый адрес больше не актуален.
CREATE TABLE IF NOT EXISTS client_residences (
  client_id bigint PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  live_address text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
-- Регистрация берётся из той же анкеты только при явно указанном совпадении.
-- Правка регистрации в карточке не меняет место проживания.
CREATE OR REPLACE VIEW client_residence_status AS
WITH latest AS (
  SELECT DISTINCT ON (client_id)
    client_id, id, COALESCE(submitted_at, accepted_at, created_at) AS recorded_at,
    NULLIF(btrim(CASE WHEN same_address THEN passport_registration ELSE live_address END), '') AS address
  FROM client_applications
  WHERE client_id IS NOT NULL AND status = 'accepted' AND purpose = 'rent'
  ORDER BY client_id, COALESCE(submitted_at, accepted_at, created_at) DESC, id DESC
)
SELECT c.id AS client_id,
       CASE WHEN m.client_id IS NOT NULL THEN m.live_address ELSE f.address END AS address,
       CASE WHEN m.client_id IS NULL THEN f.id END AS application_id,
       COALESCE(m.updated_at, f.recorded_at) AS recorded_at
FROM clients c
LEFT JOIN client_residences m ON m.client_id = c.id
LEFT JOIN latest f ON f.client_id = c.id;
