-- MD-08 Job Hunter additive MySQL tables (manual jobs, 8 application stages, resumes, drafts, interviews)
CREATE TABLE IF NOT EXISTS next_job_tracker_jobs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  company VARCHAR(255) NOT NULL,
  role_title VARCHAR(255) NOT NULL,
  source_url VARCHAR(2048) NOT NULL DEFAULT '',
  location VARCHAR(255) NOT NULL DEFAULT '',
  remote_type ENUM('remote','hybrid','onsite','unspecified') NOT NULL DEFAULT 'unspecified',
  salary_range VARCHAR(120) NOT NULL DEFAULT '',
  application_deadline DATE NULL,
  stage ENUM('saved','preparing','applied','follow_up','interview','offer','rejected','withdrawn') NOT NULL DEFAULT 'saved',
  required_skills JSON NULL,
  description TEXT NOT NULL,
  company_notes TEXT NOT NULL,
  company_contacts JSON NULL,
  company_links JSON NULL,
  applied_at DATE NULL,
  follow_up_at DATE NULL,
  follow_up_notified_at DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_job_tracker_owner_stage (owner_id, stage, updated_at),
  INDEX idx_job_tracker_followup (owner_id, follow_up_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_job_resumes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  label VARCHAR(160) NOT NULL,
  version_tag VARCHAR(48) NOT NULL DEFAULT 'v1',
  target_role VARCHAR(160) NOT NULL DEFAULT '',
  file_ref VARCHAR(512) NOT NULL DEFAULT '',
  skills JSON NULL,
  summary_notes TEXT NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_job_resumes_owner (owner_id, is_default, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_job_drafts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  job_id BIGINT UNSIGNED NOT NULL,
  resume_id BIGINT UNSIGNED NULL,
  draft_kind ENUM('cover_letter','application_answer','follow_up') NOT NULL DEFAULT 'cover_letter',
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_job_drafts_job (owner_id, job_id, draft_kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_job_interviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  job_id BIGINT UNSIGNED NOT NULL,
  round_name VARCHAR(120) NOT NULL,
  scheduled_at DATETIME NULL,
  prep_notes TEXT NOT NULL,
  outcome ENUM('scheduled','passed','rejected','cancelled','pending_feedback') NOT NULL DEFAULT 'scheduled',
  outcome_notes TEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_job_interviews_job (owner_id, job_id, scheduled_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
