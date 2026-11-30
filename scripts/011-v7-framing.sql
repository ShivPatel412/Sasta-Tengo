CREATE TABLE IF NOT EXISTS next_v7_framing_heads (
 source_sha256 CHAR(64) PRIMARY KEY, revision_id VARCHAR(160) NOT NULL, revision_digest CHAR(64) NOT NULL,
 status VARCHAR(40) NOT NULL, updated_at DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS next_v7_framing_assets (
 asset_id CHAR(64) PRIMARY KEY, mime VARCHAR(40) NOT NULL, bytes MEDIUMBLOB NOT NULL, created_at DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS next_v7_framing_dossiers (
 dossier_digest CHAR(64) PRIMARY KEY,source_sha256 CHAR(64) NOT NULL,revision_id VARCHAR(160) NOT NULL,
 candidate_id VARCHAR(160) NOT NULL,payload LONGTEXT NOT NULL,created_at DATETIME NOT NULL,
 KEY v7_dossier_source (source_sha256,revision_id,candidate_id)
);
CREATE TABLE IF NOT EXISTS next_v7_framing_candidates (
 source_sha256 CHAR(64) NOT NULL,revision_id VARCHAR(160) NOT NULL,candidate_id VARCHAR(160) NOT NULL,
 dossier_digest CHAR(64) NOT NULL,event_sequence BIGINT UNSIGNED NOT NULL DEFAULT 0,
 PRIMARY KEY(source_sha256,revision_id,candidate_id)
);
CREATE TABLE IF NOT EXISTS next_v7_framing_events (
 sequence BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,event_id CHAR(36) NOT NULL UNIQUE,
 idempotency_key CHAR(36) NOT NULL UNIQUE,source_sha256 CHAR(64) NOT NULL,revision_id VARCHAR(160) NOT NULL,
 candidate_id VARCHAR(160) NOT NULL,payload LONGTEXT NOT NULL,created_at DATETIME NOT NULL,
 KEY v7_review_events (source_sha256,sequence)
);

