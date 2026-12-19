-- Сохраняем основание переноса, не меняя суммы и даты исходных операций.
ALTER TABLE debt_entries ADD COLUMN IF NOT EXISTS fine_basis jsonb;
--> statement-breakpoint
-- Только однозначно связанные оплаты дней. Старая сумма могла уже учитывать скидку.
WITH linked AS (
  SELECT p.rental_id, p.rollback_snapshot->>'carryEntryId' AS ref,
    (p.rollback_snapshot->>'endPlannedAt')::timestamptz AT TIME ZONE 'Europe/Moscow' AS deadline,
    substring(p.note from '^Оплата ([0-9]+) дн просрочки')::int AS days, p.amount
  FROM payments p
  WHERE p.paid AND p.type='rent' AND p.rollback_snapshot->>'payKind'='overdue_days'
    AND p.rollback_snapshot->>'carryEntryId' IS NOT NULL
    AND p.rollback_snapshot->>'endPlannedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
)
UPDATE debt_entries e SET fine_basis=jsonb_build_object(
  'end',l.deadline::date,'days',l.days,'perDay',round(l.amount::numeric/nullif(l.days,0)/2))
FROM linked l
WHERE e.rental_id=l.rental_id AND e.id::text=l.ref AND e.kind='overdue_fine_carry'
  AND e.fine_basis IS NULL AND l.days>0 AND l.amount>0 AND mod(l.amount,nullif(l.days,0))=0
  AND e.amount<=l.days*round(l.amount::numeric/nullif(l.days,0)/2)
  AND (SELECT count(*) FROM linked k WHERE k.rental_id=l.rental_id AND k.ref=l.ref)=1;
