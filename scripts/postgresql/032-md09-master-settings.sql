-- MD-09 Master Settings (additive user-scoped profile, module visibility, localization, density, quiet hours, widget layout)

CREATE TABLE IF NOT EXISTS next_master_user_settings (
  owner_id BIGINT NOT NULL CONSTRAINT next_master_user_settings_owner_id_check CHECK (owner_id >= 0),
  display_title VARCHAR(120) DEFAULT '' NOT NULL,
  bio_note VARCHAR(500) DEFAULT '' NOT NULL,
  theme_mode TEXT DEFAULT 'system' NOT NULL CONSTRAINT next_master_user_settings_theme_mode_check CHECK (theme_mode IN ('light', 'dark', 'system')),
  density TEXT DEFAULT 'comfortable' NOT NULL CONSTRAINT next_master_user_settings_density_check CHECK (density IN ('comfortable', 'compact')),
  reduced_motion BOOLEAN DEFAULT FALSE NOT NULL,
  timezone VARCHAR(64) DEFAULT 'Asia/Kolkata' NOT NULL,
  date_format TEXT DEFAULT 'DD MMM YYYY' NOT NULL CONSTRAINT next_master_user_settings_date_format_check CHECK (date_format IN ('YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD MMM YYYY')),
  currency CHAR(3) DEFAULT 'INR' NOT NULL,
  language VARCHAR(16) DEFAULT 'en-IN' NOT NULL,
  hidden_modules JSONB,
  widget_layout JSONB,
  notification_categories JSONB,
  min_severity TEXT DEFAULT 'info' NOT NULL CONSTRAINT next_master_user_settings_min_severity_check CHECK (min_severity IN ('info', 'warning', 'critical')),
  quiet_hours_start CHAR(5) DEFAULT '22:00' NOT NULL,
  quiet_hours_end CHAR(5) DEFAULT '08:00' NOT NULL,
  version INTEGER DEFAULT 1 NOT NULL CONSTRAINT next_master_user_settings_version_check CHECK (version >= 0),
  created_at TIMESTAMPTZ(0) NOT NULL,
  updated_at TIMESTAMPTZ(0) NOT NULL,
  CONSTRAINT next_master_user_settings_pkey PRIMARY KEY (owner_id)
);
