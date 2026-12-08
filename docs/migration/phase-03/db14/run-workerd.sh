#!/usr/bin/env bash
# Local runtime only; never publish this harness or point it at production.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
state="$HOME/.local/state/sasta-tengo/db14"
mkdir -p "$state"
wrangler="$HOME/.npm/_npx/609f8644f8f91454/node_modules/.bin/wrangler"
test -x "$wrangler"
cat > "$state/workerd.jsonc" <<EOF
{"name":"db14-local-only","main":"$PWD/docs/migration/phase-03/db14/workerd-stage.mjs","compatibility_date":"2026-12-04","compatibility_flags":["nodejs_compat"],"assets":{"directory":"$PWD/../shivpatel-hosting-builds/public/out","binding":"ASSETS","run_worker_first":true},"vars":{"PUBLIC_API_MODE":"local","TRUSTED_PROXY_REQUIRED":"1","TRUSTED_PROXY_SECRET":"abababababababababababababababababababababababababababababababab"}}
EOF
WRANGLER_SEND_METRICS=false "$wrangler" dev --local --ip 127.0.0.1 --port 18991 --config "$state/workerd.jsonc" > "$state/workerd.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :' EXIT
node docs/migration/phase-03/db14/workerd-test.mjs
