CREATE TABLE IF NOT EXISTS next_v7_source_requests (
  request_id CHAR(36) PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  video_id CHAR(11) NOT NULL,
  source_url VARCHAR(160) NOT NULL,
  rights_confirmed BOOLEAN NOT NULL,
  state VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY v7_owner_source (owner_id,video_id)
);
