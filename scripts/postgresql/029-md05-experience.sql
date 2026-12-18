-- MD-05 Experience Management (additive extended profile metadata preserving public experience table)

CREATE TABLE IF NOT EXISTS next_experience_profiles (
  experience_id BIGINT NOT NULL CONSTRAINT next_experience_profiles_experience_id_check CHECK (experience_id >= 0),
  owner_id BIGINT NOT NULL CONSTRAINT next_experience_profiles_owner_id_check CHECK (owner_id >= 0),
  employment_type TEXT DEFAULT 'full_time' NOT NULL CONSTRAINT next_experience_profiles_employment_type_check CHECK (employment_type IN ('full_time', 'part_time', 'contract', 'freelance', 'internship', 'advisory', 'founder')),
  responsibilities JSONB,
  measurable_achievements JSONB,
  certifications JSONB,
  supporting_references JSONB,
  portfolio_visibility TEXT DEFAULT 'published_intentional' NOT NULL CONSTRAINT next_experience_profiles_portfolio_visibility_check CHECK (portfolio_visibility IN ('draft_private', 'preview_ready', 'published_intentional')),
  preview_notes VARCHAR(1000) DEFAULT '' NOT NULL,
  version INTEGER DEFAULT 1 NOT NULL CONSTRAINT next_experience_profiles_version_check CHECK (version >= 0),
  created_at TIMESTAMPTZ(0) NOT NULL,
  updated_at TIMESTAMPTZ(0) NOT NULL,
  CONSTRAINT next_experience_profiles_pkey PRIMARY KEY (experience_id)
);
CREATE INDEX IF NOT EXISTS idx_exp_profile_owner ON next_experience_profiles (owner_id, employment_type, portfolio_visibility);
