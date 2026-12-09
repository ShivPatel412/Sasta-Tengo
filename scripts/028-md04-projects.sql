-- MD-04 Advanced Project Management (additive private workspaces separating dev lifecycle from public projects)
CREATE TABLE IF NOT EXISTS next_project_workspaces (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  goals TEXT NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT '',
  priority ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
  lifecycle_state ENUM('planning','active','testing','on_hold','completed','archived') NOT NULL DEFAULT 'planning',
  readiness_state ENUM('private_draft','review_ready','approved_manual','held') NOT NULL DEFAULT 'private_draft',
  repository_url VARCHAR(2048) NOT NULL DEFAULT '',
  technologies JSON NULL,
  internal_notes TEXT NOT NULL,
  docs_markdown TEXT NOT NULL,
  resource_links JSON NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uniq_proj_ws_public_project (owner_id, project_id),
  INDEX idx_proj_ws_owner_state (owner_id, lifecycle_state, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_project_phases (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  status ENUM('planned','in_progress','completed') NOT NULL DEFAULT 'planned',
  sort_order INT NOT NULL DEFAULT 0,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_proj_phase_ws (owner_id, workspace_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_project_milestones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  phase_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  acceptance_criteria TEXT NOT NULL,
  due_date DATE NULL,
  status ENUM('open','achieved','blocked') NOT NULL DEFAULT 'open',
  completed_at DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_proj_ms_ws (owner_id, workspace_id, due_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_project_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  event_type VARCHAR(48) NOT NULL,
  summary VARCHAR(500) NOT NULL,
  metadata JSON NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_proj_events_ws (owner_id, workspace_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE next_workspace_tasks
  ADD COLUMN workspace_id BIGINT UNSIGNED NULL AFTER project_id,
  ADD COLUMN phase_id BIGINT UNSIGNED NULL AFTER workspace_id,
  ADD COLUMN milestone_id BIGINT UNSIGNED NULL AFTER phase_id,
  ADD INDEX idx_tasks_workspace (owner_id, workspace_id, phase_id, milestone_id);
