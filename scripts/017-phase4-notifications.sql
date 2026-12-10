-- Prepared only; existing master MySQL database. No notification is sent by migration.
CREATE TABLE IF NOT EXISTS next_mail_dedup (
 kind VARCHAR(20) NOT NULL,record_id BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(kind,record_id)
) ENGINE=InnoDB;
INSERT IGNORE INTO next_mail_dedup(kind,record_id) SELECT kind,record_id FROM next_mail_outbox;
CREATE TABLE IF NOT EXISTS next_mail_delivery_state (
 outbox_id BIGINT UNSIGNED PRIMARY KEY,
 status VARCHAR(24) NOT NULL DEFAULT 'pending',
 error_code VARCHAR(40) NULL,
 updated_at DATETIME NOT NULL,
 INDEX mail_delivery_status(status,updated_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS next_notification_preferences (
 id TINYINT PRIMARY KEY,policy JSON NOT NULL,updated_at DATETIME NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS next_system_notifications (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 code VARCHAR(40) NOT NULL,correlation_id CHAR(36) NOT NULL,
 created_at DATETIME NOT NULL,updated_at DATETIME NOT NULL,
 UNIQUE KEY system_notice(code,correlation_id)
) ENGINE=InnoDB;
