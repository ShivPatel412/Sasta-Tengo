-- Consent-gated lead conversation state (baseline from live 007).

CREATE TABLE IF NOT EXISTS next_lead_conversations (
  id CHAR(36) NOT NULL,
  resource TEXT NOT NULL CONSTRAINT next_lead_conversations_resource_check CHECK (resource IN ('contacts','appointments')),
  record_id BIGINT NOT NULL CONSTRAINT next_lead_conversations_record_id_check CHECK (record_id >= 0),
  phone VARCHAR(16) NOT NULL,
  consent_version VARCHAR(64) NOT NULL,
  consented_at TIMESTAMPTZ(0) NOT NULL,
  state TEXT NOT NULL CONSTRAINT next_lead_conversations_state_check CHECK (state IN ('queued','dispatching','accepted','uncertain','collecting','appointment_requested','human_takeover','opted_out','error')),
  version INTEGER DEFAULT 1 NOT NULL CONSTRAINT next_lead_conversations_version_check CHECK (version >= 0),
  preferred_call_at TIMESTAMPTZ(0),
  timezone VARCHAR(80),
  created_at TIMESTAMPTZ(0) NOT NULL,
  updated_at TIMESTAMPTZ(0) NOT NULL,
  CONSTRAINT next_lead_conversations_pkey PRIMARY KEY (id),
  CONSTRAINT lead_source UNIQUE (resource, record_id)
);
CREATE INDEX IF NOT EXISTS dispatch_queue ON next_lead_conversations (state, created_at);
