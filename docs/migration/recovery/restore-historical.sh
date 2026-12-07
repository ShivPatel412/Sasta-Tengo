#!/usr/bin/env bash
set -euo pipefail
umask 077
archive=${1:?Supply the protected archive extraction directory}
work=$(mktemp -d)
stage="studio-recovery-db-$$"
volume="$stage-data"
cleanup(){
 docker rm -fv "$stage" >/dev/null 2>&1 || :
 docker volume rm "$volume" >/dev/null 2>&1 || :
 rm -rf -- "$work"
}
trap cleanup EXIT
test -d "$archive/mysql-datadir/_data/shiv_master_local"
python3 - "$archive/mysql-config.json" "$work/root.cnf" <<'PY'
import json,sys
from pathlib import Path
v=json.loads(Path(sys.argv[1]).read_text())['root_password']
assert v
Path(sys.argv[2]).write_text('[client]\nuser=root\npassword='+json.dumps(v)+'\nsocket=/var/run/mysqld/mysqld.sock\n')
PY
docker volume create "$volume" >/dev/null
docker run --rm --network none --pull=never -v "$archive/mysql-datadir/_data:/archive:ro" -v "$volume:/stage" --entrypoint sh mysql:8.4 -ec 'cp -a /archive/. /stage/; rm -f /stage/mysql.sock /stage/mysql.sock.lock /stage/mysqlx.sock /stage/mysqlx.sock.lock; chown -R mysql:mysql /stage'
echo 'Archive datadir copied to disposable volume'
docker run -d --pull=never --name "$stage" --network none -v "$volume:/var/lib/mysql" -v "$work/root.cnf:/protected.cnf:ro" mysql:8.4 --skip-networking --super-read-only=ON >/dev/null
sql(){ docker exec -i "$stage" mysql --defaults-extra-file=/protected.cnf -NB shiv_master_local "$@"; }
ready=0
for i in $(seq 1 35);do
 if sql -e 'SELECT 1' >/dev/null 2>"$work/error";then ready=1;break;fi
 if test "$(docker inspect -f '{{.State.Running}}' "$stage")" = false;then break;fi
 sleep 1
done
if test "$ready" != 1;then
 printf 'Historical restore unavailable, MySQL client and server codes\n'
 sed -nE 's/^ERROR ([0-9]+).*/\1/p' "$work/error" | head -1
 docker logs --tail 10 "$stage" 2>&1 | grep -oE 'MY-[0-9]+' | sort -u || :
 exit 1
fi
sql <<'SQL'
START TRANSACTION READ ONLY;
SELECT 'tables',COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE();
SELECT 'projects',COUNT(*),GROUP_CONCAT(id ORDER BY id) FROM projects;
SELECT 'photos',COUNT(*) FROM studio_photos;
SELECT 'drafts',COUNT(*) FROM project_automation_drafts;
SELECT 'users',COUNT(*) FROM users;
SELECT 'sessions',COUNT(*) FROM next_sessions;
SELECT 'outbox',COUNT(*) FROM next_mail_outbox;
ROLLBACK;
SQL
sql -e 'SELECT storage_key,sha256 FROM studio_photos' > "$work/photos.tsv"
python3 - "$archive" "$work/photos.tsv" <<'PY'
import hashlib,sys
from pathlib import Path
s=Path(sys.argv[1]);obj={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in (s/'instagram-media').iterdir()}
for label,p in [('historical',Path(sys.argv[2])),('live',s/'photos-reference.tsv')]:
 rows=[l.split('\t') for l in p.read_text().splitlines()]
 print(label,'photo key matches',sum(Path(k).name in obj for k,h in rows),'of',len(rows),'stored SHA-256 matches',sum(obj.get(Path(k).name)==h for k,h in rows))
PY
docker rm -fv "$stage" >/dev/null
docker volume rm "$volume" >/dev/null
echo 'PASS historical restore queries and cleanup'
