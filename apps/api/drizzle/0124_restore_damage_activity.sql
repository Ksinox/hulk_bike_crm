-- Старая форма «Оплата по акту» провела эти платежи без события в журнале.
-- Восстанавливаем только подтверждённые операции. Суммы и проводки не меняем.
DO $restore$
BEGIN
  PERFORM pg_advisory_xact_lock(721004);
  WITH verified (payment_id, rental_id, report_id, amount, paid_at) AS (
    VALUES
      (491, 172, 25, 4000, TIMESTAMPTZ '2026-07-07T05:16:22.191Z'),
      (638, 232, 31, 9800, TIMESTAMPTZ '2026-07-23T10:51:52.692Z')
  )
  INSERT INTO activity_log (user_name, entity, entity_id, action, summary, meta, created_at)
  SELECT 'система', 'damage_report', p.damage_report_id, 'payment',
         format('Аренда #%s · оплата ущерба %s ₽ по акту №%s · запись восстановлена по платежу №%s',
                lpad(p.rental_id::text, 4, '0'), p.amount, p.damage_report_id, p.id),
         jsonb_build_object(
           'paymentId', p.id, 'rentalId', p.rental_id, 'damageReportId', p.damage_report_id,
           'amount', p.amount, 'method', p.method, 'paidAt', p.paid_at,
           'paidOn', (p.paid_at AT TIME ZONE 'Europe/Moscow')::date,
           'recordedAt', p.created_at, 'restoredAt', now(), 'restoredBy', '0124_restore_damage_activity'
         ), p.paid_at
  FROM verified v
  JOIN payments p ON p.id = v.payment_id AND p.rental_id = v.rental_id
    AND p.damage_report_id = v.report_id AND p.amount = v.amount AND p.paid_at = v.paid_at
  JOIN damage_reports dr ON dr.id = p.damage_report_id AND dr.rental_id = p.rental_id
  JOIN rentals r ON r.id = p.rental_id
  WHERE p.paid AND p.type = 'damage' AND p.method = 'transfer'
    AND p.note LIKE 'Оплата по акту%' AND p.debtor_receipt_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM activity_log a
      WHERE a.meta->>'paymentId' = p.id::text
         OR (a.entity = 'payment' AND a.entity_id = p.id)
         OR (a.created_at BETWEEN least(p.created_at, p.paid_at) - INTERVAL '1 minute'
                              AND greatest(p.created_at, p.paid_at) + INTERVAL '1 minute'
             AND ((a.entity = 'damage_report' AND a.entity_id = p.damage_report_id)
               OR (a.entity = 'rental' AND a.entity_id = p.rental_id)
               OR (a.entity = 'client' AND a.entity_id = r.client_id)
               OR (a.entity = 'debtor' AND a.entity_id IN (
                 SELECT d.id FROM debtors d WHERE d.damage_report_id = p.damage_report_id
               ))))
    );
END
$restore$;
