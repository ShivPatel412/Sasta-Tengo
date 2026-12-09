-- MD-15 Prompt Library (additive private prompts, collections, revisions, safe template vars, evaluations, links)
CREATE TABLE IF NOT EXISTS next_prompt_collections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  parent_id BIGINT UNSIGNED NULL,
  name VARCHAR(120) NOT NULL,
  category ENUM('development','business','research','automation','writing','personal_productivity') NOT NULL DEFAULT 'development',
  description VARCHAR(1000) NOT NULL DEFAULT '',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uniq_prompt_col (owner_id, parent_id, name),
  INDEX idx_prompt_col_owner (owner_id, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_prompts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  collection_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  description VARCHAR(2000) NOT NULL DEFAULT '',
  content LONGTEXT NOT NULL,
  category ENUM('development','business','research','automation','writing','personal_productivity') NOT NULL DEFAULT 'development',
  tags JSON NULL,
  target_model_id BIGINT UNSIGNED NULL,
  target_model_name VARCHAR(160) NOT NULL DEFAULT '',
  intended_use VARCHAR(500) NOT NULL DEFAULT '',
  variables JSON NULL,
  is_favorite TINYINT(1) NOT NULL DEFAULT 0,
  current_version INT UNSIGNED NOT NULL DEFAULT 1,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_prompts_owner_cat (owner_id, category, is_favorite, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_prompt_revisions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  prompt_id BIGINT UNSIGNED NOT NULL,
  version_num INT UNSIGNED NOT NULL DEFAULT 1,
  summary VARCHAR(255) NOT NULL,
  title_snapshot VARCHAR(255) NOT NULL,
  content_snapshot LONGTEXT NOT NULL,
  variables_snapshot JSON NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_prompt_rev (owner_id, prompt_id, version_num)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_prompt_evaluations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  prompt_id BIGINT UNSIGNED NOT NULL,
  model_id BIGINT UNSIGNED NULL,
  run_id BIGINT UNSIGNED NULL,
  rendered_input TEXT NOT NULL,
  variables_used JSON NULL,
  output_text LONGTEXT NOT NULL,
  rating TINYINT UNSIGNED NULL,
  notes VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  INDEX idx_prompt_eval (owner_id, prompt_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_prompt_links (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  prompt_id BIGINT UNSIGNED NOT NULL,
  target_type ENUM('project_workspace','idea','kb_document','automation_workflow') NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  relation_label VARCHAR(80) NOT NULL DEFAULT 'used_in',
  created_at DATETIME NOT NULL,
  UNIQUE KEY uniq_prompt_link (owner_id, prompt_id, target_type, target_id),
  INDEX idx_prompt_link_target (owner_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
