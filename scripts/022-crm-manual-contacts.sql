-- Additive. Existing contacts retain their submission classification.
ALTER TABLE contacts ADD COLUMN is_manual TINYINT UNSIGNED NOT NULL DEFAULT 0;
