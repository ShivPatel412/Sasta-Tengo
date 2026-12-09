-- MD-06 Gaming Studio additive tables (staged sources and controlled reel reviews; never triggers real publication or worker dispatch)
CREATE TABLE IF NOT EXISTS next_gaming_sources (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  video_id VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_url VARCHAR(500) NOT NULL,
  source_type ENUM('youtube_video','youtube_live','stream_vod') NOT NULL DEFAULT 'youtube_video',
  game_title VARCHAR(120) NOT NULL DEFAULT '',
  notes VARCHAR(500) NOT NULL DEFAULT '',
  rights_confirmed TINYINT(1) NOT NULL DEFAULT 0,
  dispatch_status ENUM('staged_only','blocked_disabled') NOT NULL DEFAULT 'staged_only',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uniq_gaming_source_video (owner_id, video_id),
  INDEX idx_gaming_sources_game (owner_id, game_title, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS next_gaming_reel_reviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  reel_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  job_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  title VARCHAR(255) NOT NULL DEFAULT '',
  game_title VARCHAR(120) NOT NULL DEFAULT '',
  platform_target ENUM('all','instagram','youtube','private') NOT NULL DEFAULT 'private',
  review_status ENUM('PENDING_REVIEW','APPROVED','REJECTED','HOLD') NOT NULL DEFAULT 'PENDING_REVIEW',
  review_notes VARCHAR(1000) NOT NULL DEFAULT '',
  publication_blocked TINYINT(1) NOT NULL DEFAULT 1,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uniq_gaming_review_key (owner_id, reel_key),
  INDEX idx_gaming_review_status (owner_id, review_status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
