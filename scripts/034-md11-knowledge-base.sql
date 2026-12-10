-- MD-11 Knowledge Base (additive private repository integrated with Idea Vault, Projects, and Tasks)
CREATE TABLE IF NOT EXISTS next_kb_collections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  parent_id BIGINT UNSIGNED NULL,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uniq_kb_collection_name (owner_id, parent_id, name),
  INDEX idx_kb_col_owner (owner_id, category, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_kb_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  collection_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  doc_kind ENUM('markdown_note','uploaded_doc','reference_summary') NOT NULL DEFAULT 'markdown_note',
  format ENUM('md','txt','json','pdf','other') NOT NULL DEFAULT 'md',
  filename VARCHAR(255) NOT NULL DEFAULT '',
  mime_type VARCHAR(120) NOT NULL DEFAULT 'text/markdown',
  byte_size INT UNSIGNED NOT NULL DEFAULT 0,
  raw_content LONGTEXT NOT NULL,
  extracted_text LONGTEXT NOT NULL,
  tags JSON NULL,
  indexing_status ENUM('indexed','text_only','binary_unindexed','unavailable') NOT NULL DEFAULT 'indexed',
  embedding_status ENUM('unavailable','pending','ready') NOT NULL DEFAULT 'unavailable',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_kb_docs_owner_updated (owner_id, updated_at),
  INDEX idx_kb_docs_collection (owner_id, collection_id, doc_kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_kb_links (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  document_id BIGINT UNSIGNED NOT NULL,
  target_type ENUM('project_workspace','idea','task','prompt_ref','document') NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  relation_label VARCHAR(80) NOT NULL DEFAULT 'references',
  created_at DATETIME NOT NULL,
  UNIQUE KEY uniq_kb_link (owner_id, document_id, target_type, target_id),
  INDEX idx_kb_link_target (owner_id, target_type, target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_kb_revisions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  document_id BIGINT UNSIGNED NOT NULL,
  version_num INT UNSIGNED NOT NULL DEFAULT 1,
  summary VARCHAR(255) NOT NULL,
  title_snapshot VARCHAR(255) NOT NULL,
  content_snapshot LONGTEXT NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_kb_rev_doc (owner_id, document_id, version_num)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
