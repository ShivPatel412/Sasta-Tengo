#!/usr/bin/env bash
# Read-only checks for Studio. Exit nonzero on a failed check for the scheduler.
set -euo pipefail
studio=${STUDIO_ORIGIN:-https://studio.shivpatel.in}
apex=${WEBSITE_ORIGIN:-https://shivpatel.in}
container=${STUDIO_CONTAINER:-serveros-sasta-tengo-app-1}
failed=0
check(){ local name=$1;shift; if "$@"; then printf 'PASS %s\n' "$name"; else printf 'FAIL %s\n' "$name";failed=1;fi; }
http(){ test "$(curl -4 --max-time 8 -sS -o /dev/null -w '%{http_code}' "$1")" = "$2"; }
api(){
 curl -4 --max-time 8 -fsS "$studio/api/v1/projects" |
  python3 -c 'import json,sys;v=json.load(sys.stdin);assert isinstance(v,list) and all(isinstance(x,dict) and "id" in x and "title" in x for x in v)'
}
container_status(){ test "$(docker inspect -f '{{.State.Health.Status}}' "$container")" = healthy; }
sql_status(){
 docker exec "$container" node --input-type=module -e 'import {database} from "./lib/db.mjs";const p=database();try{const [[r]]=await p.query("SELECT 1 n");if(Number(r.n)!==1)process.exitCode=1}finally{await p.end()}' 2>/dev/null
}
check apex http "$apex/" 200
check studio-login http "$studio/dashboard/login" 200
check studio-public-project-schema api
check anonymous-admin-session http "$studio/api/admin/session" 401
check docker-health container_status
check mysql-query sql_status
check cloudflared systemctl is-active --quiet cloudflared
exit "$failed"
