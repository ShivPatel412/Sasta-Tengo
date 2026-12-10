CREATE TABLE IF NOT EXISTS next_crm_leads (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    contact_id BIGINT UNSIGNED NULL,
    title VARCHAR(255) NOT NULL,
    category VARCHAR(120) NULL,
    stage ENUM(
        'new',
        'contacted',
        'qualified',
        'proposal_sent',
        'negotiation',
        'won',
        'lost',
        'on_hold'
    ) NOT NULL DEFAULT 'new',
    priority ENUM(
        'low',
        'normal',
        'high',
        'urgent'
    ) NOT NULL DEFAULT 'normal',
    estimated_value DECIMAL(15,2) NULL,
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    expected_close_date DATE NULL,
    version INT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    INDEX crm_lead_stage (stage, updated_at),
    INDEX crm_lead_contact (contact_id),
    INDEX crm_lead_priority (priority),
    INDEX crm_lead_close_date (expected_close_date)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS next_crm_lead_sources (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    resource ENUM('contacts','appointments') NOT NULL,
    record_id BIGINT UNSIGNED NOT NULL,
    created_at DATETIME NOT NULL,
    UNIQUE KEY crm_unique_source (resource, record_id),
    INDEX crm_source_lead (lead_id),
    FOREIGN KEY (lead_id) REFERENCES next_crm_leads(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS next_crm_activity (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    actor_id BIGINT UNSIGNED NULL,
    event_type VARCHAR(64) NOT NULL,
    previous_value JSON NULL,
    new_value JSON NULL,
    created_at DATETIME NOT NULL,
    INDEX crm_activity_lead (lead_id, created_at),
    FOREIGN KEY (lead_id) REFERENCES next_crm_leads(id)
) ENGINE=InnoDB;
