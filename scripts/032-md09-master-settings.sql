-- MD-09 Master Settings (additive user-scoped profile, module visibility, localization, density, quiet hours, widget layout)
CREATE TABLE IF NOT EXISTS next_master_user_settings (
  owner_id BIGINT UNSIGNED PRIMARY KEY,
  display_title VARCHAR(120) NOT NULL DEFAULT '',
  bio_note VARCHAR(500) NOT NULL DEFAULT '',
  theme_mode ENUM('light','dark','system') NOT NULL DEFAULT 'system',
  density ENUM('comfortable','compact') NOT NULL DEFAULT 'comfortable',
  reduced_motion TINYINT(1) NOT NULL DEFAULT 0,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  date_format ENUM('YYYY-MM-DD','DD/MM/YYYY','MM/DD/YYYY','DD MMM YYYY') NOT NULL DEFAULT 'DD MMM YYYY',
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  language VARCHAR(16) NOT NULL DEFAULT 'en-IN',
  hidden_modules JSON NULL,
  widget_layout JSON NULL,
  notification_categories JSON NULL,
  min_severity ENUM('info','warning','critical') NOT NULL DEFAULT 'info',
  quiet_hours_start CHAR(5) NOT NULL DEFAULT '22:00',
  quiet_hours_end CHAR(5) NOT NULL DEFAULT '08:00',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
