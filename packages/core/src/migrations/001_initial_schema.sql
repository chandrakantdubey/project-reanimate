-- Reanimate initial schema
-- All timestamps are TIMESTAMPTZ (UTC).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  github_installation_id TEXT,
  repo_full_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id),
  environment TEXT NOT NULL,
  service_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, environment, service_name)
);

CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id),
  fingerprint TEXT NOT NULL,
  alertname TEXT NOT NULL,
  service TEXT NOT NULL,
  environment TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
  status TEXT NOT NULL DEFAULT 'firing' CHECK (status IN ('firing', 'acknowledged', 'resolved')),
  summary TEXT,
  starts_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 0,
  -- One incident per alert episode
  UNIQUE (project_id, environment, fingerprint, starts_at)
);

CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents (project_id, status, starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_service ON incidents (project_id, service, starts_at DESC);

CREATE TABLE IF NOT EXISTS alert_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id),
  -- sha256(episodeKey + ':' + status + ':' + endsAtOrNull) — idempotent delivery
  event_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('firing', 'resolved')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alert_events_incident ON alert_events (incident_id, received_at);

CREATE TABLE IF NOT EXISTS investigations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id),
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','collecting','analyzing','hypothesis_ready','insufficient_evidence','failed')),
  attempt INTEGER NOT NULL DEFAULT 0,
  model TEXT,
  input_hash CHAR(64),
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  model_call_count INTEGER DEFAULT 0,
  failure_reason TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_investigations_incident ON investigations (incident_id, attempt);

CREATE TABLE IF NOT EXISTS evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id UUID NOT NULL REFERENCES investigations(id),
  kind TEXT NOT NULL CHECK (kind IN ('metric','trace','log','deployment','source_diff','gap')),
  source TEXT NOT NULL CHECK (source IN ('prometheus','tempo','loki','github','deployment_record','none')),
  reference JSONB NOT NULL,
  summary TEXT NOT NULL,
  redacted BOOLEAN NOT NULL DEFAULT false,
  redaction_note TEXT,
  sha256 CHAR(64) NOT NULL,
  content JSONB NOT NULL,
  occurred_at TIMESTAMPTZ,
  time_range_start TIMESTAMPTZ,
  time_range_end TIMESTAMPTZ,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  gap_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_evidence_investigation ON evidence (investigation_id, kind);

CREATE TABLE IF NOT EXISTS hypotheses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigation_id UUID NOT NULL REFERENCES investigations(id),
  rank INTEGER NOT NULL,
  summary TEXT NOT NULL,
  confidence TEXT NOT NULL CHECK (confidence IN ('low','medium','high')),
  supporting_evidence_ids UUID[] NOT NULL DEFAULT '{}',
  contradicting_evidence_ids UUID[] NOT NULL DEFAULT '{}',
  alternatives TEXT[] NOT NULL DEFAULT '{}',
  validation_plan TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS patch_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id),
  investigation_id UUID NOT NULL REFERENCES investigations(id),
  repo TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  base_sha TEXT NOT NULL,
  action JSONB NOT NULL,
  diff_content TEXT NOT NULL,
  diff_hash CHAR(64) NOT NULL,
  policy_version TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'patch_proposed' CHECK (state IN ('patch_proposed','verifying','validation_failed','awaiting_approval','rejected','approved','pr_pending','pr_failed','pr_opened','stale')),
  version INTEGER NOT NULL DEFAULT 0,
  stale_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_proposals_incident ON patch_proposals (incident_id);

CREATE TABLE IF NOT EXISTS verification_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id UUID NOT NULL REFERENCES patch_proposals(id),
  runner_image_digest TEXT NOT NULL,
  diff_hash CHAR(64) NOT NULL,
  base_sha TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','running','passed','failed','timeout','infrastructure_error')),
  original_result JSONB,
  patched_result JSONB,
  policy_checks JSONB NOT NULL DEFAULT '[]',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id UUID NOT NULL REFERENCES patch_proposals(id),
  actor_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
  rejection_reason TEXT,
  proposal_version INTEGER NOT NULL,
  diff_hash CHAR(64) NOT NULL,
  base_sha TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pull_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id UUID NOT NULL REFERENCES patch_proposals(id),
  repo TEXT NOT NULL,
  number INTEGER NOT NULL,
  url TEXT NOT NULL,
  head_ref TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (proposal_id),
  UNIQUE (repo, head_ref)
);

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  correlation_id TEXT,
  outcome TEXT,
  metadata JSONB,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events (entity_type, entity_id, at DESC);

CREATE TABLE IF NOT EXISTS outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  -- stable idempotency key for the BullMQ job
  job_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  attempt INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox (created_at) WHERE published_at IS NULL;

CREATE TABLE IF NOT EXISTS lab_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('idle','preparing','healthy','injecting','observing','completed','resetting','failed')),
  settings JSONB NOT NULL,
  started_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  cleaned_up_at TIMESTAMPTZ,
  linked_incident_id UUID REFERENCES incidents(id),
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One active run per environment
CREATE UNIQUE INDEX IF NOT EXISTS idx_lab_runs_one_active
  ON lab_runs (environment)
  WHERE status IN ('preparing','healthy','injecting','observing','resetting');

-- Private ground truth — investigator roles must never query this
CREATE TABLE IF NOT EXISTS lab_run_ground_truth (
  run_id UUID PRIMARY KEY REFERENCES lab_runs(id) ON DELETE CASCADE,
  scenario TEXT NOT NULL,
  expected_diagnosis TEXT NOT NULL,
  expected_action TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS deployment_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service TEXT NOT NULL,
  environment TEXT NOT NULL,
  sha TEXT NOT NULL,
  previous_sha TEXT,
  deployed_at TIMESTAMPTZ NOT NULL,
  release_id TEXT,
  diff_url TEXT,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (service, environment, sha)
);

CREATE INDEX IF NOT EXISTS idx_deployments_window ON deployment_observations (service, environment, deployed_at DESC);

CREATE TABLE IF NOT EXISTS incident_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id),
  event_sequence BIGINT NOT NULL,
  kind TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resource_id TEXT,
  resource_kind TEXT,
  summary TEXT,
  metadata JSONB,
  UNIQUE (incident_id, event_sequence)
);

CREATE INDEX IF NOT EXISTS idx_incident_events_seq ON incident_events (incident_id, event_sequence DESC);

-- Default project for MVP (single configured project)
INSERT INTO projects (id, name, repo_full_name)
VALUES ('00000000-0000-0000-0000-000000000001', 'Reanimate Demo', 'reanimate/shop-workload')
ON CONFLICT (id) DO NOTHING;

-- Default services
INSERT INTO services (project_id, environment, service_name) VALUES
  ('00000000-0000-0000-0000-000000000001', 'demo', 'checkout'),
  ('00000000-0000-0000-0000-000000000001', 'demo', 'payment')
ON CONFLICT DO NOTHING;
