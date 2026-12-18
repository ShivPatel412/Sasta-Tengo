-- Control room host snapshot table (baseline from live 004).

CREATE TABLE IF NOT EXISTS next_control_snapshot (
  id SMALLINT NOT NULL CONSTRAINT next_control_snapshot_id_check CHECK (id >= 0 AND id <= 255),
  collected_ms BIGINT NOT NULL CONSTRAINT next_control_snapshot_collected_ms_check CHECK (collected_ms >= 0),
  payload JSONB NOT NULL,
  CONSTRAINT next_control_snapshot_pkey PRIMARY KEY (id)
);
