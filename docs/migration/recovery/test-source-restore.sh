#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
source=${1:?Provide the protected snapshot JSON}
tmp=$(mktemp -d)
p="studio-recovery-source-$$"
trap 'docker rm -fv "$p" >/dev/null 2>&1 || :; rm -rf -- "$tmp"' EXIT
python3 "$here/restore-source.py" "$source" > "$tmp/source.sql"
password=$(openssl rand -hex 24)
docker run -d --pull=never --name "$p" --network none --memory 768m -e MYSQL_ROOT_PASSWORD="$password" -e MYSQL_DATABASE=studio_source_recovery mysql:8.4 >/dev/null
sql(){ docker exec -i -e MYSQL_PWD="$password" "$p" mysql -uroot -NB studio_source_recovery "$@"; }
for _ in $(seq 1 45);do if sql -h127.0.0.1 -e 'SELECT 1' >/dev/null 2>&1;then break;fi;sleep 1;done
if ! sql < "$tmp/source.sql" > "$tmp/restore.log" 2>&1;then
 grep -oE 'ERROR [0-9]+ \([^)]*\) at line [0-9]+' "$tmp/restore.log" | tail -4 || :
 exit 1
fi
python3 - "$source" <<'PYSQL' | sql > "$tmp/counts"
import json,re,sys
for table in json.load(open(sys.argv[1]))['counts']:
 assert re.fullmatch(r'[a-zA-Z0-9_]+',table)
 print("SELECT '"+table+"',COUNT(*) FROM "+chr(96)+table+chr(96)+";")
PYSQL
sql -e 'SELECT COUNT(*),SUM(OCTET_LENGTH(bytes)) FROM next_v7_framing_assets' > "$tmp/binary"
python3 - "$source" "$tmp" <<'PY'
from pathlib import Path
import json,sys
snapshot=json.load(open(sys.argv[1]));tmp=Path(sys.argv[2])
actual={k:int(v) for k,v in (line.split() for line in (tmp/'counts').read_text().splitlines())}
assert actual==snapshot["counts"], {k:(actual.get(k),snapshot["counts"].get(k)) for k in actual.keys()|snapshot["counts"].keys() if actual.get(k)!=snapshot["counts"].get(k)}
assets=snapshot['rowsData']['next_v7_framing_assets']
expected=[len(assets),sum(len(r['bytes']['data']) for r in assets)]
assert list(map(int,(tmp/'binary').read_text().split()))==expected
print('PASS source MariaDB export restored to isolated MySQL 8.4')
print('Verified row counts',len(actual),'tables',sum(actual.values()),'rows')
print('Verified V7 media count and size',*expected)
PY
