-- Additive, owner-scoped notification acknowledgement. Test only in isolation in MD-01.

CREATE TABLE IF NOT EXISTS next_master_notification_reads (
  owner_id BIGINT NOT NULL CONSTRAINT next_master_notification_reads_owner_id_check CHECK (owner_id >= 0),
  event_key VARCHAR(160) NOT NULL,
  read_at TIMESTAMPTZ(0) NOT NULL,
  CONSTRAINT next_master_notification_reads_pkey PRIMARY KEY (owner_id, event_key)
);
