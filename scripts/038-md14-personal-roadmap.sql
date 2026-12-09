-- MD-14 Personal Roadmap (additive goals, milestones, learning items, skills, habits, journal, cross-module links)
CREATE TABLE IF NOT EXISTS next_personal_goals (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  category ENUM('career','business','financial','learning','personal') NOT NULL DEFAULT 'personal',
  timeframe ENUM('daily','weekly','monthly','quarterly','annual') NOT NULL DEFAULT 'quarterly',
  title VARCHAR(255) NOT NULL,
  description VARCHAR(4000) NOT NULL DEFAULT '',
  target_date DATE NULL,
  remind_at DATE NULL,
  status ENUM('active','completed','on_hold','archived') NOT NULL DEFAULT 'active',
  progress_percent TINYINT UNSIGNED NOT NULL DEFAULT 0,
  linked_task_id BIGINT UNSIGNED NULL,
  linked_workspace_id BIGINT UNSIGNED NULL,
  linked_job_id BIGINT UNSIGNED NULL,
  linked_business_goal_id BIGINT UNSIGNED NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_rm_goals_owner (owner_id, category, timeframe, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_personal_milestones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  goal_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  target_metric VARCHAR(160) NOT NULL DEFAULT '',
  is_completed TINYINT(1) NOT NULL DEFAULT 0,
  due_date DATE NULL,
  linked_task_id BIGINT UNSIGNED NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_rm_ms_goal (owner_id, goal_id, is_completed)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_learning_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  goal_id BIGINT UNSIGNED NULL,
  item_type ENUM('course','topic','resource','study_task') NOT NULL DEFAULT 'course',
  title VARCHAR(255) NOT NULL,
  provider_or_url VARCHAR(512) NOT NULL DEFAULT '',
  status ENUM('planned','in_progress','completed') NOT NULL DEFAULT 'planned',
  progress_percent TINYINT UNSIGNED NOT NULL DEFAULT 0,
  notes VARCHAR(2000) NOT NULL DEFAULT '',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_rm_learn_owner (owner_id, status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_personal_skills (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  skill_name VARCHAR(120) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT '',
  current_level TINYINT UNSIGNED NOT NULL DEFAULT 1,
  target_level TINYINT UNSIGNED NOT NULL DEFAULT 5,
  learning_activities VARCHAR(1000) NOT NULL DEFAULT '',
  linked_workspace_id BIGINT UNSIGNED NULL,
  notes VARCHAR(1000) NOT NULL DEFAULT '',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_rm_skills_owner (owner_id, skill_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_personal_habits (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  goal_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  schedule_type ENUM('daily','weekly','custom') NOT NULL DEFAULT 'daily',
  target_per_week TINYINT UNSIGNED NOT NULL DEFAULT 5,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_rm_habits_owner (owner_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_personal_habit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  habit_id BIGINT UNSIGNED NOT NULL,
  completed_date DATE NOT NULL,
  notes VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  UNIQUE KEY uniq_habit_log_day (owner_id, habit_id, completed_date),
  INDEX idx_rm_hlog_habit (owner_id, habit_id, completed_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_personal_journal (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  goal_id BIGINT UNSIGNED NULL,
  entry_date DATE NOT NULL,
  title VARCHAR(255) NOT NULL,
  reflection TEXT NOT NULL,
  mood_or_focus VARCHAR(80) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  INDEX idx_rm_journal_owner (owner_id, entry_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
