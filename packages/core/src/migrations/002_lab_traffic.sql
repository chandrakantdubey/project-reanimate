-- Bounded synthetic traffic counters per lab run (written by the lab controller)
ALTER TABLE lab_runs ADD COLUMN IF NOT EXISTS traffic_sent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lab_runs ADD COLUMN IF NOT EXISTS traffic_ok INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lab_runs ADD COLUMN IF NOT EXISTS traffic_failed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lab_runs ADD COLUMN IF NOT EXISTS baseline_checked_at TIMESTAMPTZ;
