-- Prepared only; existing master MySQL database. No collector or scheduler is activated.
CREATE TABLE IF NOT EXISTS next_backend_health_history (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 correlation_id CHAR(36) NOT NULL,status VARCHAR(16) NOT NULL,payload JSON NOT NULL,
 created_at DATETIME NOT NULL,
 INDEX backend_health_time(created_at,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
