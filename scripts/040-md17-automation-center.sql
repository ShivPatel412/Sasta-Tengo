-- MD-17 Automation Center (additive workflow metadata, cross-module links, and manual synthetic audit log)
CREATE TABLE IF NOT EXISTS next_automation_metadata (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  workflow_id VARCHAR(128) NOT NULL,
  display_name VARCHAR(255) NOT NULL DEFAULT '',
  category VARCHAR(80) NOT NULL DEFAULT 'general',
  tags JSON NULL,
  schedule_summary VARCHAR(160) NOT NULL DEFAULT '',
  allow_synthetic_test TINYINT(1) NOT NULL DEFAULT 0,
  project_workspace_id BIGINT UNSIGNED NULL,
  crm_lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  task_id BIGINT UNSIGNED NULL,
  gaming_job_id VARCHAR(128) NOT NULL DEFAULT '',
  notes VARCHAR(2000) NOT NULL DEFAULT '',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uniq_auto_meta_wf (owner_id, workflow_id),
  INDEX idx_auto_meta_cat (owner_id, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_automation_audit (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  workflow_id VARCHAR(128) NOT NULL,
  action_type ENUM('manual_synthetic_run','retry_queued','blocked_production_dispatch') NOT NULL,
  idempotency_key VARCHAR(160) NOT NULL DEFAULT '',
  correlation_id CHAR(36) NOT NULL,
  status VARCHAR(40) NOT NULL,
  reason VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  INDEX idx_auto_audit_wf (owner_id, workflow_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
