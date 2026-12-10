-- MD-16 Server Control (additive read-only collector backup ledger and audited service operations)
CREATE TABLE IF NOT EXISTS next_server_backups (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  backup_name VARCHAR(180) NOT NULL,
  target_scope VARCHAR(120) NOT NULL,
  storage_location VARCHAR(255) NOT NULL DEFAULT '',
  byte_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
  checksum_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  restoration_verified TINYINT(1) NOT NULL DEFAULT 0,
  verification_note VARCHAR(500) NOT NULL DEFAULT 'Fresh backup restoration remains unverified',
  recorded_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_srv_backups_owner (owner_id, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_server_service_ops (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  service_name VARCHAR(80) NOT NULL,
  operation_type ENUM('inspect_status','restart','stop','deploy') NOT NULL DEFAULT 'inspect_status',
  status ENUM('recorded','blocked_by_policy','failed') NOT NULL DEFAULT 'blocked_by_policy',
  reason VARCHAR(500) NOT NULL DEFAULT '',
  correlation_id CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_srv_ops_owner (owner_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
