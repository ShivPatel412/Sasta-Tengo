-- Dashboard appearance preferences (baseline from live 002).

CREATE TABLE IF NOT EXISTS next_dashboard_preferences (
  user_id BIGINT NOT NULL CONSTRAINT next_dashboard_preferences_user_id_check CHECK (user_id >= 0),
  primary_color CHAR(7) NOT NULL,
  secondary_color CHAR(7) NOT NULL,
  updated_at TIMESTAMPTZ(0) NOT NULL,
  font_style VARCHAR(16) DEFAULT 'system' NOT NULL,
  text_size SMALLINT DEFAULT 14 NOT NULL CONSTRAINT next_dashboard_preferences_text_size_check CHECK (text_size >= 0 AND text_size <= 255),
  heading_size SMALLINT DEFAULT 35 NOT NULL CONSTRAINT next_dashboard_preferences_heading_size_check CHECK (heading_size >= 0 AND heading_size <= 255),
  dark_color CHAR(7),
  white_color CHAR(7),
  CONSTRAINT next_dashboard_preferences_pkey PRIMARY KEY (user_id)
);
