#!/usr/bin/env bash
set -euo pipefail
db=sasta-db03c-restore
sql(){ docker exec -i "$db" mysql -uroot -NB restore_reconcile; }
sql <<'SQL'
SELECT 'TABLE',table_name,engine,table_collation,COALESCE(auto_increment,0) FROM information_schema.tables WHERE table_schema=DATABASE() ORDER BY table_name;
SELECT 'INDEX',table_name,index_name,non_unique,GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema=DATABASE() GROUP BY table_name,index_name,non_unique ORDER BY table_name,index_name;
SELECT 'FK',table_name,column_name,referenced_table_name,referenced_column_name FROM information_schema.key_column_usage WHERE table_schema=DATABASE() AND referenced_table_name IS NOT NULL;
SELECT 'COUNT', 'projects',COUNT(*) FROM projects UNION ALL SELECT 'COUNT','experience',COUNT(*) FROM experience UNION ALL SELECT 'COUNT','categories',COUNT(*) FROM project_types UNION ALL SELECT 'COUNT','contacts',COUNT(*) FROM contacts UNION ALL SELECT 'COUNT','appointments',COUNT(*) FROM appointments UNION ALL SELECT 'COUNT','outbox',COUNT(*) FROM next_mail_outbox UNION ALL SELECT 'COUNT','users',COUNT(*) FROM users;
SELECT 'MUTEX',id FROM next_booking_mutex;
SELECT 'INVALID_JSON','projects',COUNT(*) FROM projects WHERE (gallery IS NOT NULL AND NOT JSON_VALID(gallery)) OR (technologies IS NOT NULL AND NOT JSON_VALID(technologies));
SELECT 'INVALID_JSON','experience',COUNT(*) FROM experience WHERE (highlights IS NOT NULL AND NOT JSON_VALID(highlights)) OR (technologies IS NOT NULL AND NOT JSON_VALID(technologies));
SELECT 'INVALID_JSON','dossiers',COUNT(*) FROM next_v7_framing_dossiers WHERE payload IS NOT NULL AND NOT JSON_VALID(payload);
SELECT 'INVALID_JSON','events',COUNT(*) FROM next_v7_framing_events WHERE payload IS NOT NULL AND NOT JSON_VALID(payload);
SELECT 'ORPHAN','draft projects',COUNT(*) FROM project_automation_drafts d LEFT JOIN projects p ON d.project_id=p.id WHERE d.project_id IS NOT NULL AND p.id IS NULL;
SELECT 'V7','assets',COUNT(*) FROM next_v7_framing_assets UNION ALL SELECT 'V7','dossiers',COUNT(*) FROM next_v7_framing_dossiers UNION ALL SELECT 'V7','candidates',COUNT(*) FROM next_v7_framing_candidates UNION ALL SELECT 'V7','heads',COUNT(*) FROM next_v7_framing_heads UNION ALL SELECT 'V7','requests',COUNT(*) FROM next_v7_source_requests;
SELECT 'BAD_HASH',COUNT(*) FROM next_v7_framing_assets WHERE asset_id<>SHA2(bytes,256);
SELECT 'DRAFT',status,COUNT(*) FROM project_automation_drafts GROUP BY status;
SELECT 'WORKSPACE',COUNT(*) FROM next_workspace_tasks;
SELECT 'PREFERENCES',COUNT(*) FROM next_dashboard_preferences;
SQL
tables=$(sql <<'SQL'
SELECT table_name FROM information_schema.tables WHERE table_schema=DATABASE() ORDER BY table_name;
SQL
)
for t in $tables; do
 printf 'CHECK %s\n' "$t"
 printf 'CHECK TABLE `%s` EXTENDED; SELECT "ROWS", "%s",COUNT(*) FROM `%s`;\n' "$t" "$t" "$t" | sql
done
sql <<'SQL'
SELECT 'ORPHAN','V7 candidate dossier',COUNT(*) FROM next_v7_framing_candidates c LEFT JOIN next_v7_framing_dossiers d ON c.dossier_digest=d.dossier_digest AND c.source_sha256=d.source_sha256 AND c.revision_id=d.revision_id AND c.candidate_id=d.candidate_id WHERE d.dossier_digest IS NULL;
SELECT 'ORPHAN','V7 heads',COUNT(*) FROM next_v7_framing_heads h LEFT JOIN next_v7_framing_dossiers d ON h.source_sha256=d.source_sha256 AND h.revision_id=d.revision_id WHERE d.dossier_digest IS NULL;
SELECT 'ORPHAN','V7 source owners',COUNT(*) FROM next_v7_source_requests r LEFT JOIN users u ON r.owner_id=u.id WHERE u.id IS NULL;
SELECT 'ORPHAN','preferences owners',COUNT(*) FROM next_dashboard_preferences p LEFT JOIN users u ON p.user_id=u.id WHERE u.id IS NULL;
SELECT 'ACCOUNT','bcrypt format',COUNT(*) FROM users WHERE password REGEXP '^[$]2[aby][$][0-9]{2}[$]';
SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND extra LIKE '%auto_increment%';
SQL
while read -r t c; do
 printf 'SELECT "AUTO_INCREMENT", "%s",MAX(`%s`),(SELECT AUTO_INCREMENT FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name="%s") FROM `%s`;\n' "$t" "$c" "$t" "$t" | sql
done < <(printf "SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND extra LIKE '%%auto_increment%%';" | sql)
