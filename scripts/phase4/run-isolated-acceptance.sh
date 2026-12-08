#!/usr/bin/env bash
# PREPARED ONLY: executing this file is a separate acceptance task.
set -euo pipefail
if [ "${1:---plan}" != --execute ]; then echo 'PLAN: run prepared HTTP/SQL checks only inside a labelled synthetic isolated application.'; exit 0; fi
[ "${PHASE4_ACCEPTANCE_APPROVED:-0}" = 1 ] || { echo 'Independent acceptance approval required' >&2; exit 1; }
app=${PHASE4_ACCEPTANCE_APP:?Labelled isolated container}
case "$app" in phase4-*) ;; *) echo 'Refusing a non-staging container name' >&2; exit 1;; esac
[ -n "${PHASE4_SYNTHETIC_PASSWORD:-}" ] || { echo 'Synthetic fixture password required' >&2; exit 1; }
STAGE_APP="$app" python3 - <<'PY'
import json,os,subprocess
def inspect(kind,name):
 return json.loads(subprocess.check_output(['docker',kind,'inspect',name],text=True))[0]
app=inspect('container',os.environ['STAGE_APP'])
env=dict(x.split('=',1) for x in app['Config']['Env'] if '=' in x)
if (app['Config'].get('Labels') or {}).get('sasta.phase4.role')!='acceptance':raise SystemExit('Missing isolated acceptance label')
if app['HostConfig'].get('PortBindings'):raise SystemExit('Acceptance app must not publish host ports')
if not env.get('DB_NAME','').startswith('phase4_') or env.get('DB_HOST') in ('shiv-master-mysql','localhost','127.0.0.1'):raise SystemExit('Unsafe database target')
if env.get('MIGRATION_READ_ONLY')!='0' or env.get('MAIL_DELIVERY_ENABLED')!='0' or env.get('PROJECT_AUTOMATION_AUTO_PUBLISH')!='0':raise SystemExit('Unsafe acceptance flags')
for key in ['STUDIO_N8N_WEBHOOK_KEY','SHIV_JOB_API_TOKEN','PROJECT_AUTOMATION_KEY','CRON_SECRET']:
 if env.get(key) and not env[key].startswith('synthetic-'):raise SystemExit('Real integration credentials forbidden in acceptance container')
db=inspect('container',env['DB_HOST'])
if (db['Config'].get('Labels') or {}).get('sasta.phase4.role')!='acceptance-database':raise SystemExit('Unsafe database container')
if db['HostConfig'].get('PortBindings'):raise SystemExit('Database host ports forbidden')
for c in [app,db]:
 for mount in c.get('Mounts',[]):
  source=mount.get('Source','')
  if source.startswith('/home/patelsastatengo/server-data/') or 'shiv-master' in source:raise SystemExit('Production data mounts forbidden')
 networks=c['NetworkSettings']['Networks']
 if not networks:raise SystemExit('Missing isolated network')
 for name in networks:
  if not inspect('network',name).get('Internal'):raise SystemExit('Network must be internal')
PY
cd "$(dirname "$0")/../.."
docker exec -i -e PHASE4_SYNTHETIC_PASSWORD "$app" node --input-type=module - < tests/phase4-backend.acceptance.mjs
