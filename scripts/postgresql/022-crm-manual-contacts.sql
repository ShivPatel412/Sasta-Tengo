-- Additive. Existing contacts retain their submission classification.

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS is_manual BOOLEAN DEFAULT FALSE NOT NULL;
