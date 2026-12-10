-- MD-13 Business Hub (additive private business workspaces, offerings, ledger, goals, CRM/project/idea links)
CREATE TABLE IF NOT EXISTS next_businesses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,
  description TEXT NOT NULL,
  industry VARCHAR(120) NOT NULL DEFAULT '',
  lifecycle ENUM('ideation','validating','active','scaling','paused','archived') NOT NULL DEFAULT 'ideation',
  website_url VARCHAR(512) NOT NULL DEFAULT '',
  goals_summary TEXT NOT NULL,
  startup_plan JSON NULL,
  internal_notes TEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_biz_owner_lifecycle (owner_id, lifecycle, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_business_offerings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  business_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('service','product') NOT NULL DEFAULT 'service',
  name VARCHAR(180) NOT NULL,
  description VARCHAR(2000) NOT NULL DEFAULT '',
  estimated_price DECIMAL(15,2) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  dev_status ENUM('concept','building','ready','launched','retired') NOT NULL DEFAULT 'concept',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_biz_off_biz (owner_id, business_id, dev_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_business_ledger (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  business_id BIGINT UNSIGNED NOT NULL,
  entry_type ENUM('revenue','expense') NOT NULL,
  title VARCHAR(255) NOT NULL,
  category VARCHAR(100) NOT NULL DEFAULT '',
  amount DECIMAL(15,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  payment_status ENUM('paid','pending','invoiced','refunded','recurring') NOT NULL DEFAULT 'paid',
  is_recurring TINYINT(1) NOT NULL DEFAULT 0,
  recurrence_interval ENUM('none','monthly','quarterly','annual') NOT NULL DEFAULT 'none',
  entry_date DATE NOT NULL,
  reference VARCHAR(255) NOT NULL DEFAULT '',
  notes VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  INDEX idx_biz_ledger_biz (owner_id, business_id, entry_date),
  INDEX idx_biz_ledger_type (owner_id, entry_type, currency, payment_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_business_goals (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  business_id BIGINT UNSIGNED NOT NULL,
  goal_type ENUM('revenue','milestone','customer','operational') NOT NULL DEFAULT 'milestone',
  title VARCHAR(255) NOT NULL,
  target_value VARCHAR(120) NOT NULL DEFAULT '',
  current_value VARCHAR(120) NOT NULL DEFAULT '',
  target_date DATE NULL,
  status ENUM('planned','in_progress','achieved','blocked') NOT NULL DEFAULT 'planned',
  notes VARCHAR(1000) NOT NULL DEFAULT '',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_biz_goals_biz (owner_id, business_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_business_links (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  business_id BIGINT UNSIGNED NOT NULL,
  target_type ENUM('crm_lead','contact','project_workspace','task','idea') NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  relation_label VARCHAR(80) NOT NULL DEFAULT 'related',
  created_at DATETIME NOT NULL,
  UNIQUE KEY uniq_biz_link (owner_id, business_id, target_type, target_id),
  INDEX idx_biz_link_target (owner_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
