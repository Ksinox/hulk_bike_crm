-- NULL сохраняет прежний тариф для всех существующих сессий.
ALTER TABLE parking_sessions ADD COLUMN IF NOT EXISTS waiver text;
ALTER TABLE parking_sessions ADD COLUMN IF NOT EXISTS sticker_id bigint;
