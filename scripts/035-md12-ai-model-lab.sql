-- MD-12 AI Model Lab (additive local model registry, runtime safety, benchmarks, evaluations)
CREATE TABLE IF NOT EXISTS next_ai_runtimes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  provider_type ENUM('llama_cpp','ollama','openai_local','external_optional') NOT NULL DEFAULT 'ollama',
  endpoint_url VARCHAR(512) NOT NULL DEFAULT '',
  is_enabled TINYINT(1) NOT NULL DEFAULT 0,
  allowlisted TINYINT(1) NOT NULL DEFAULT 0,
  is_paid_external TINYINT(1) NOT NULL DEFAULT 0,
  health_status ENUM('installed','available_remotely','unavailable','unknown') NOT NULL DEFAULT 'unknown',
  max_concurrency TINYINT UNSIGNED NOT NULL DEFAULT 1,
  timeout_ms INT UNSIGNED NOT NULL DEFAULT 15000,
  notes VARCHAR(500) NOT NULL DEFAULT '',
  last_checked_at DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_ai_rt_owner (owner_id, provider_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_ai_models (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  runtime_id BIGINT UNSIGNED NULL,
  name VARCHAR(160) NOT NULL,
  version_tag VARCHAR(80) NOT NULL DEFAULT '',
  architecture VARCHAR(80) NOT NULL DEFAULT '',
  parameter_size VARCHAR(40) NOT NULL DEFAULT '',
  quantization VARCHAR(40) NOT NULL DEFAULT '',
  license VARCHAR(80) NOT NULL DEFAULT '',
  source VARCHAR(255) NOT NULL DEFAULT '',
  availability ENUM('installed','available_remotely','unavailable','unknown') NOT NULL DEFAULT 'unknown',
  est_vram_mib INT UNSIGNED NULL,
  est_ram_mib INT UNSIGNED NULL,
  measured_vram_mib INT UNSIGNED NULL,
  measured_tps DECIMAL(8,2) NULL,
  rtx3080_verified TINYINT(1) NOT NULL DEFAULT 0,
  idea_id BIGINT UNSIGNED NULL,
  kb_document_id BIGINT UNSIGNED NULL,
  notes TEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_ai_models_owner (owner_id, availability, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_ai_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  model_id BIGINT UNSIGNED NOT NULL,
  runtime_id BIGINT UNSIGNED NULL,
  prompt_id BIGINT UNSIGNED NULL,
  prompt_text TEXT NOT NULL,
  settings JSON NULL,
  status ENUM('completed','cancelled','error','blocked') NOT NULL DEFAULT 'completed',
  response_text LONGTEXT NOT NULL,
  latency_ms INT UNSIGNED NOT NULL DEFAULT 0,
  prompt_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  completion_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  tokens_per_sec DECIMAL(8,2) NULL,
  error_message VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  INDEX idx_ai_runs_model (owner_id, model_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_ai_benchmarks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  model_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  dataset_name VARCHAR(120) NOT NULL DEFAULT '',
  prompt_count INT UNSIGNED NOT NULL DEFAULT 1,
  avg_latency_ms INT UNSIGNED NOT NULL DEFAULT 0,
  tokens_per_sec DECIMAL(8,2) NULL,
  output_chars INT UNSIGNED NOT NULL DEFAULT 0,
  peak_vram_mib INT UNSIGNED NULL,
  notes VARCHAR(1000) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  INDEX idx_ai_bench_model (owner_id, model_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_ai_evaluations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  model_id BIGINT UNSIGNED NOT NULL,
  run_id BIGINT UNSIGNED NULL,
  criteria VARCHAR(255) NOT NULL,
  dataset_label VARCHAR(120) NOT NULL DEFAULT '',
  input_text TEXT NOT NULL,
  expected_answer TEXT NOT NULL,
  actual_output LONGTEXT NOT NULL,
  score TINYINT UNSIGNED NULL,
  human_review_notes VARCHAR(1000) NOT NULL DEFAULT '',
  reviewer_status ENUM('pending','passed','needs_work','failed') NOT NULL DEFAULT 'pending',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_ai_eval_model (owner_id, model_id, reviewer_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
