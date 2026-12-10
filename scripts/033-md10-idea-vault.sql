-- MD-10 Idea Vault (additive private research and future-project management workspace)
CREATE TABLE IF NOT EXISTS next_ideas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT '',
  collection_name VARCHAR(80) NOT NULL DEFAULT '',
  tags JSON NULL,
  priority ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
  stage ENUM('saved','researching','on_hold','ready','converted','archived') NOT NULL DEFAULT 'saved',
  problem_statement TEXT NOT NULL,
  target_audience TEXT NOT NULL,
  proposed_solution TEXT NOT NULL,
  business_opportunity TEXT NOT NULL,
  research_notes JSON NULL,
  business_research JSON NULL,
  technical_research JSON NULL,
  revisit_at DATE NULL,
  converted_workspace_id BIGINT UNSIGNED NULL,
  converted_at DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uniq_idea_converted_workspace (owner_id, converted_workspace_id),
  INDEX idx_ideas_owner_stage (owner_id, stage, updated_at),
  INDEX idx_ideas_owner_category (owner_id, category, collection_name),
  INDEX idx_ideas_revisit (owner_id, revisit_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_idea_conversations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  idea_id BIGINT UNSIGNED NOT NULL,
  provider ENUM('chatgpt','gemini','claude','other') NOT NULL DEFAULT 'chatgpt',
  title VARCHAR(255) NOT NULL,
  import_method ENUM('pasted','file_export','share_link') NOT NULL DEFAULT 'pasted',
  share_url VARCHAR(2048) NOT NULL DEFAULT '',
  source_filename VARCHAR(255) NOT NULL DEFAULT '',
  content LONGTEXT NOT NULL,
  untrusted_notice VARCHAR(160) NOT NULL DEFAULT 'Imported as untrusted text',
  created_at DATETIME NOT NULL,
  INDEX idx_idea_conv_idea (owner_id, idea_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_idea_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  idea_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  doc_type ENUM('pdf','text','markdown','json','other') NOT NULL DEFAULT 'markdown',
  filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL DEFAULT 'text/plain',
  byte_size INT UNSIGNED NOT NULL DEFAULT 0,
  extracted_text LONGTEXT NOT NULL,
  notes TEXT NOT NULL,
  extraction_status ENUM('extracted','stored_unindexed','unsupported') NOT NULL DEFAULT 'extracted',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_idea_docs_idea (owner_id, idea_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_idea_resources (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  idea_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('website','github','tutorial','dataset','tool','reference') NOT NULL DEFAULT 'website',
  title VARCHAR(255) NOT NULL,
  url VARCHAR(2048) NOT NULL,
  collection_name VARCHAR(80) NOT NULL DEFAULT '',
  notes TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_idea_res_idea (owner_id, idea_id, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_idea_roadmap_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  idea_id BIGINT UNSIGNED NOT NULL,
  item_kind ENUM('research_task','phase','milestone') NOT NULL DEFAULT 'research_task',
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  acceptance_criteria TEXT NOT NULL,
  status ENUM('planned','in_progress','completed') NOT NULL DEFAULT 'planned',
  due_date DATE NULL,
  linked_task_id BIGINT UNSIGNED NULL,
  sort_order INT NOT NULL DEFAULT 0,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_idea_roadmap_idea (owner_id, idea_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_idea_reminders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  idea_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  remind_at DATE NOT NULL,
  status ENUM('pending','snoozed','done','dismissed') NOT NULL DEFAULT 'pending',
  notes VARCHAR(500) NOT NULL DEFAULT '',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_idea_rem_owner (owner_id, status, remind_at),
  INDEX idx_idea_rem_idea (owner_id, idea_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_idea_revisions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  idea_id BIGINT UNSIGNED NOT NULL,
  revision_num INT UNSIGNED NOT NULL DEFAULT 1,
  summary VARCHAR(255) NOT NULL,
  snapshot JSON NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_idea_rev_idea (owner_id, idea_id, revision_num)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
