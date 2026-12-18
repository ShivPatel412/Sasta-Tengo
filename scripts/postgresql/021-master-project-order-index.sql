-- Prepared for separate production approval. Applied only to MD-01 isolated fixtures.
-- Check existing index names/definitions before applying to another environment.

CREATE INDEX IF NOT EXISTS md01_projects_updated ON projects (updated_at, id, title, category);
