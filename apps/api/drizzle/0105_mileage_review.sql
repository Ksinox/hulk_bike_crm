-- Показания не меняем. Первичная сверка однократная, при рестарте
-- уже проверенные вручную машины не должны снова попасть в очередь.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema = 'public'
                 AND table_name = 'scooters' AND column_name = 'mileage_needs_check') THEN
    ALTER TABLE scooters ADD COLUMN mileage_needs_check boolean NOT NULL DEFAULT true;
    UPDATE scooters s SET mileage_needs_check = (
      s.mileage <= 0 OR s.mileage > 1000000 OR coalesce(s.last_oil_change_mileage,0) > s.mileage
      OR EXISTS (SELECT FROM rentals r JOIN return_inspections i ON i.rental_id = r.id
                 WHERE r.scooter_id = s.id AND i.mileage_at_return > s.mileage)
      OR EXISTS (SELECT FROM activity_log a WHERE a.entity = 'scooter' AND a.entity_id = s.id
                 AND a.action = 'mileage_corrected' AND a.meta->>'after' = s.mileage::text)
      OR EXISTS (SELECT FROM scooters b WHERE b.purchase_batch = s.purchase_batch
                 AND trim(s.purchase_batch) <> '' AND b.id <> s.id AND b.mileage = s.mileage)
    );
  END IF;
END $$;
