#!/usr/bin/env bash
set -euo pipefail
umask 077
snapshot=${1:?Provide protected source snapshot JSON}
backup=${2:?Provide verified local backup directory}
key=${3:?Provide its separate recovery key file}
root=$(cd "$(dirname "$0")/../phase-02" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cp "$root"/{restore-staging.sh,test-stage-session.mjs,reconcile-projects.py} "$work/"
python3 - "$snapshot" "$work/source-projects.json" <<'PY'
import json,sys
with open(sys.argv[1],encoding='utf-8') as file:
    rows=json.load(file)['rowsData']['projects']
for row in rows:
    for key in ('gallery','technologies'):
        if isinstance(row[key],str):
            row[key]=json.loads(row[key])
    row['is_featured']=bool(int(row['is_featured']))
    row['order']=int(row['order'])
with open(sys.argv[2],'w',encoding='utf-8') as file:
    json.dump(rows,file)
PY
sed -i 's@^curl -fsS .*"$tmp/public.json"$@cp -- "$RECOVERY_RAW_PROJECTS" "$tmp/public.json"@' "$work/restore-staging.sh"
grep -q '^cp -- "$RECOVERY_RAW_PROJECTS"' "$work/restore-staging.sh"
RECOVERY_RAW_PROJECTS="$work/source-projects.json" bash "$work/restore-staging.sh" "$backup" "$key"
