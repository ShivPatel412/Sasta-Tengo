-- Additive CRM follow-up reminders table.
CREATE TABLE IF NOT EXISTS next_crm_reminders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  entity_type ENUM('contact','lead','appointment') NOT NULL,
  entity_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title VARCHAR(255) NOT NULL,
  notes TEXT NULL,
  priority ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
  due_at DATETIME NOT NULL,
  status ENUM('pending','completed','cancelled') NOT NULL DEFAULT 'pending',
  completed_at DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX crm_reminder_due (status, due_at),
  INDEX crm_reminder_entity (entity_type, entity_id),
  INDEX crm_reminder_owner (owner_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
