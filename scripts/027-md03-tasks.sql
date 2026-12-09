-- MD-03 Advanced Task Management (additive schema extending next_workspace_tasks)
ALTER TABLE next_workspace_tasks
  MODIFY COLUMN status ENUM('todo','in_progress','review','on_hold','done') NOT NULL DEFAULT 'todo',
  ADD COLUMN project_id BIGINT UNSIGNED NULL AFTER project_name,
  ADD COLUMN lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER project_id,
  ADD COLUMN category VARCHAR(64) NOT NULL DEFAULT '' AFTER lead_id,
  ADD COLUMN tags JSON NULL AFTER category,
  ADD COLUMN start_date DATE NULL AFTER tags,
  ADD COLUMN estimated_minutes INT UNSIGNED NULL AFTER due_date,
  ADD COLUMN completed_at DATETIME NULL AFTER estimated_minutes,
  ADD COLUMN recurrence_rule JSON NULL AFTER completed_at,
  ADD COLUMN recurrence_parent_id BIGINT UNSIGNED NULL AFTER recurrence_rule,
  ADD COLUMN recurrence_key VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER recurrence_parent_id,
  ADD UNIQUE KEY uniq_task_recurrence_key (recurrence_key),
  ADD INDEX idx_tasks_due (owner_id, status, due_date),
  ADD INDEX idx_tasks_project (owner_id, project_id),
  ADD INDEX idx_tasks_lead (owner_id, lead_id);

CREATE TABLE IF NOT EXISTS next_task_subtasks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  task_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  is_completed TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_task_subtasks_task (owner_id, task_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_task_dependencies (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  task_id BIGINT UNSIGNED NOT NULL,
  depends_on_task_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uniq_task_dependency (owner_id, task_id, depends_on_task_id),
  INDEX idx_task_dep_reverse (owner_id, depends_on_task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_task_time_entries (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  task_id BIGINT UNSIGNED NOT NULL,
  entry_type ENUM('timer','manual') NOT NULL DEFAULT 'manual',
  notes VARCHAR(500) NOT NULL DEFAULT '',
  started_at DATETIME NOT NULL,
  ended_at DATETIME NULL,
  duration_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  is_running TINYINT(1) NOT NULL DEFAULT 0,
  active_timer_lock BIGINT UNSIGNED NULL UNIQUE,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_task_time_task (owner_id, task_id, id),
  INDEX idx_task_time_owner_start (owner_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_task_saved_filters (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  filters JSON NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_task_saved_filters_owner (owner_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_system_notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL,
  correlation_id CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY system_notice (code, correlation_id)
) ENGINE=InnoDB;
