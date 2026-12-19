-- У записей без координат остаётся прежнее поведение в списке заметок.
ALTER TABLE note_stickers ADD COLUMN IF NOT EXISTS placement jsonb;
