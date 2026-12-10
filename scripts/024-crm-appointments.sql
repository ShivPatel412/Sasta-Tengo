-- Additive CRM appointment management fields and immutable event history.
-- Preserves all existing appointments and public booking behavior.
ALTER TABLE appointments
  ADD COLUMN contact_id BIGINT UNSIGNED NULL,
  ADD COLUMN lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN meeting_type VARCHAR(40) NULL,
  ADD COLUMN meeting_location VARCHAR(255) NULL,
  ADD COLUMN meeting_url VARCHAR(2048) NULL,
  ADD COLUMN duration_minutes SMALLINT UNSIGNED NULL,
  ADD COLUMN version INT UNSIGNED NOT NULL DEFAULT 1,
  ADD INDEX appointments_contact (contact_id),
  ADD INDEX appointments_lead_id (lead_id);

CREATE TABLE IF NOT EXISTS next_crm_appointment_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  appointment_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NULL,
  event_type VARCHAR(64) NOT NULL,
  previous_value JSON NULL,
  new_value JSON NULL,
  created_at DATETIME NOT NULL,
  INDEX crm_appt_event_idx (appointment_id, created_at),
  CONSTRAINT crm_appt_event_fk FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
