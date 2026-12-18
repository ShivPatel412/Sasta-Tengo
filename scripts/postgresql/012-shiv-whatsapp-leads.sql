-- WhatsApp lead state + ON UPDATE CURRENT_TIMESTAMP trigger equivalent + claim deduplication (baseline from live 012).

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := CURRENT_TIMESTAMP(0);
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS shiv_whatsapp_message_claims (
  message_id VARCHAR(191) NOT NULL,
  sender VARCHAR(20) NOT NULL,
  claimed_at TIMESTAMPTZ(0) DEFAULT CURRENT_TIMESTAMP(0) NOT NULL,
  CONSTRAINT shiv_whatsapp_message_claims_pkey PRIMARY KEY (message_id)
);
CREATE INDEX IF NOT EXISTS idx_claim_sender_time ON shiv_whatsapp_message_claims (sender, claimed_at);

CREATE TABLE IF NOT EXISTS shiv_whatsapp_leads (
  sender VARCHAR(20) NOT NULL,
  name VARCHAR(255) DEFAULT '' NOT NULL,
  service VARCHAR(255) DEFAULT '' NOT NULL,
  budget VARCHAR(255) DEFAULT '' NOT NULL,
  timeline VARCHAR(255) DEFAULT '' NOT NULL,
  status VARCHAR(40) DEFAULT 'new' NOT NULL,
  source VARCHAR(40) DEFAULT 'whatsapp' NOT NULL,
  summary TEXT,
  booking_request TEXT,
  handoff_requested BOOLEAN DEFAULT FALSE NOT NULL,
  follow_up_at TIMESTAMPTZ(0),
  last_message_id VARCHAR(191) DEFAULT '' NOT NULL,
  created_at TIMESTAMPTZ(0) DEFAULT CURRENT_TIMESTAMP(0) NOT NULL,
  updated_at TIMESTAMPTZ(0) DEFAULT CURRENT_TIMESTAMP(0) NOT NULL,
  CONSTRAINT shiv_whatsapp_leads_pkey PRIMARY KEY (sender)
);
CREATE INDEX IF NOT EXISTS idx_leads_followup ON shiv_whatsapp_leads (follow_up_at, status);
CREATE INDEX IF NOT EXISTS idx_leads_status ON shiv_whatsapp_leads (status);
CREATE INDEX IF NOT EXISTS idx_leads_updated ON shiv_whatsapp_leads (updated_at);

DROP TRIGGER IF EXISTS trg_shiv_whatsapp_leads_updated_at ON shiv_whatsapp_leads;
CREATE TRIGGER trg_shiv_whatsapp_leads_updated_at
  BEFORE UPDATE ON shiv_whatsapp_leads
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
