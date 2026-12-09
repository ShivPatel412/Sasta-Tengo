-- MD-05 Experience Management (additive extended profile metadata preserving public experience table)
CREATE TABLE IF NOT EXISTS next_experience_profiles (
  experience_id BIGINT UNSIGNED PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  employment_type ENUM('full_time','part_time','contract','freelance','internship','advisory','founder') NOT NULL DEFAULT 'full_time',
  responsibilities JSON NULL,
  measurable_achievements JSON NULL,
  certifications JSON NULL,
  supporting_references JSON NULL,
  portfolio_visibility ENUM('draft_private','preview_ready','published_intentional') NOT NULL DEFAULT 'published_intentional',
  preview_notes VARCHAR(1000) NOT NULL DEFAULT '',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_exp_profile_owner (owner_id, employment_type, portfolio_visibility)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
