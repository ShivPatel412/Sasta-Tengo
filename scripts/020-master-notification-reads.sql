-- Additive, owner-scoped notification acknowledgement. Test only in isolation in MD-01.
CREATE TABLE IF NOT EXISTS next_master_notification_reads (
 owner_id BIGINT UNSIGNED NOT NULL,
 event_key VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 read_at DATETIME NOT NULL,
 PRIMARY KEY(owner_id,event_key)
) ENGINE=InnoDB;
