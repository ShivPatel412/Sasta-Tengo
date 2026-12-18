-- Gaming V7 source request intake (baseline from live 010).

CREATE TABLE IF NOT EXISTS next_v7_source_requests (
  request_id CHAR(36) NOT NULL,
  owner_id BIGINT NOT NULL CONSTRAINT next_v7_source_requests_owner_id_check CHECK (owner_id >= 0),
  video_id CHAR(11) NOT NULL,
  source_url VARCHAR(160) NOT NULL,
  rights_confirmed BOOLEAN NOT NULL,
  state VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ(0) NOT NULL,
  CONSTRAINT next_v7_source_requests_pkey PRIMARY KEY (request_id),
  CONSTRAINT v7_owner_source UNIQUE (owner_id, video_id)
);
