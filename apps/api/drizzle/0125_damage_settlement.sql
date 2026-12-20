-- У действующих актов и ревизий согласованного снижения по умолчанию нет.
ALTER TABLE damage_reports ADD COLUMN IF NOT EXISTS settlement jsonb;
--> statement-breakpoint
ALTER TABLE damage_report_revisions ADD COLUMN IF NOT EXISTS settlement jsonb;
