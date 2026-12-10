#!/usr/bin/env bash
# Runs the compiled appointment API against a disposable MySQL database.
set -euo pipefail
image=${1:?Provide a local Sasta Tengo image}
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tag="st05d-$$-$RANDOM"
db="$tag-db"; app="$tag-app"; peer="$tag-peer"; net="$tag-net"; volume="$tag-dbdata"
password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
day=$(date -u -d '+10 days' +%F)
cleanup() {
  local resource
  docker rm -f -v "$app" "$peer" "$db" >/dev/null 2>&1 || :
  docker network rm "$net" >/dev/null 2>&1 || :
  docker volume rm "$volume" >/dev/null 2>&1 || :
  for resource in "container:$app" "container:$peer" "container:$db" "network:$net" "volume:$volume"; do
    if docker "${resource%%:*}" inspect "${resource#*:}" >/dev/null 2>&1; then
      echo "CLEANUP FAIL $resource"; exit 1
    fi
  done
  echo 'CLEANUP PASS'
}
trap cleanup EXIT
docker image inspect "$image" mysql:8.4 >/dev/null
docker network create --internal "$net" >/dev/null
docker volume create "$volume" >/dev/null
docker run -d --pull=never --name "$db" --network "$net" -v "$volume:/var/lib/mysql" \
  -e MYSQL_ROOT_PASSWORD="$password" -e MYSQL_DATABASE=st05d mysql:8.4 >/dev/null
sql() { docker exec -i -e MYSQL_PWD="$password" "$db" mysql -uroot -NB st05d "$@"; }
wait_db() {
  for ((i=0;i<60;i++)); do
    docker exec -e MYSQL_PWD="$password" "$db" mysql -uroot -h127.0.0.1 -e 'SELECT 1' >/dev/null 2>&1 && return
    sleep 1
  done
  echo 'Isolated MySQL did not start' >&2; return 1
}
wait_db
cat "$src/scripts/000-fresh-portfolio.sql" "$src/scripts/001-next-support.sql" "$src/scripts/017-phase4-notifications.sql" | sql
sql <<'SQL'
INSERT INTO services (id,title,description,is_active,created_at,updated_at)
VALUES (1,'ST05D One','Synthetic',1,UTC_TIMESTAMP(),UTC_TIMESTAMP()),
       (2,'ST05D Two','Synthetic',1,UTC_TIMESTAMP(),UTC_TIMESTAMP()),
       (3,'ST05D Inactive','Synthetic',0,UTC_TIMESTAMP(),UTC_TIMESTAMP());
INSERT INTO users(id,name,email,password,created_at,updated_at)
VALUES (1,'Synthetic owner','st05d-admin@example.invalid','unused',UTC_TIMESTAMP(),UTC_TIMESTAMP());
INSERT INTO next_sessions(token_hash,user_id,expires_at)
VALUES (SHA2(REPEAT('a',64),256),1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 HOUR));
SQL
start_app() {
  local target=$1 readonly=$2
  docker run -d --pull=never --name "$target" --network "$net" \
    -e DB_HOST="$db" -e DB_NAME=st05d -e DB_USER=root -e DB_PASSWORD="$password" -e DB_SSL=false \
    -e MIGRATION_READ_ONLY="$readonly" -e MAIL_DELIVERY_ENABLED=0 -e LOCAL_PREVIEW=0 \
    -e APP_ORIGIN=http://localhost:3000 -e ADMIN_EMAIL=st05d-admin@example.invalid \
    -e TZ=Asia/Kolkata -e TRUST_CF_CONNECTING_IP=1 -e RATE_LIMIT_SECRET="$password" "$image" >/dev/null
  for ((i=0;i<30;i++)); do
    docker exec "$target" node -e 'fetch("http://127.0.0.1:3000/api/v1/services").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1 && return
    sleep 1
  done
  echo 'Isolated app did not start' >&2; return 1
}
start_app "$app" 0
start_app "$peer" 0
request() {
  docker exec -i "$app" node --input-type=module - "$peer" "$@" <<'JS'
const [peer, scenario, bucket, at, id] = process.argv.slice(2);
const origin = "http://localhost:3000";
const booking = (date, service=1) => ({service_id:service,client_name:"Synthetic client",client_email:"booking@example.invalid",client_phone:"+911234567890",appointment_date:date});
async function send(host, path, method, body, auth=false) {
  const headers = {"content-type":"application/json", "cf-connecting-ip":"198.51.100."+bucket, origin};
  if (auth) headers.cookie="shiv_admin="+"a".repeat(64);
  const res = await fetch("http://"+host+":3000"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const data=await res.json();
  return scenario==="services" ? res.status+":"+data.map(x=>x.id).join(",") : res.status;
}
const single = (body,host="127.0.0.1")=>send(host,"/api/v1/appointments","POST",body);
const admin = (method, auth, body)=>send("127.0.0.1","/api/admin/appointments/"+id,method,body,auth);
let result;
switch (scenario) {
  case "services": result=await send("127.0.0.1","/api/v1/services","GET");break;
  case "invalid-service": result=await single(booking(at,999));break;
  case "inactive": result=await single(booking(at,3));break;
  case "invalid": result=await single({...booking(at),client_email:"invalid",client_phone:""});break;
  case "same": case "across": result=(await Promise.all([single(booking(at)),single(booking(at,scenario==="same"?1:2),peer)])).sort().join(",");break;
  case "rate": {const codes=[];for(let h=1;h<7;h++)codes.push(await single(booking(at+"T"+String(h).padStart(2,"0")+":00:00Z")));result=codes.join(",");break;}
  case "cancel": case "reopen": result=await admin("PUT",true,{status:scenario==="cancel"?"cancelled":"confirmed"});break;
  case "unauthorized": result=(await Promise.all([admin("GET",false),admin("PUT",false,{status:"cancelled"}),admin("DELETE",false)])).join(",");break;
  case "readonly": {
    result=(await Promise.all([single(booking(at),peer),send(peer,"/api/admin/appointments/"+id,"PUT",{status:"cancelled"},true)])).join(",");
    break;
  }
  default: result=await single(booking(at));break;
}
console.log(result);
JS
}
val() { sql -e "$1"; }
rows() { val "SELECT COUNT(*) FROM appointments WHERE appointment_date='$day $1'"; }
counts() { val 'SELECT (SELECT COUNT(*) FROM appointments),(SELECT COUNT(*) FROM next_mail_outbox),(SELECT COUNT(*) FROM next_rate_limits)'; }
pass=0; fail=0
check() {
  if [[ $2 == "$3" ]]; then echo "PASS $1"; pass=$((pass+1))
  else printf 'FAIL %s (expected %s, got %s)\n' "$1" "$3" "$2"; fail=$((fail+1)); fi
}
check booking_mutex_seed "$(val 'SELECT id FROM next_booking_mutex ORDER BY id')" 1
check active_service_list "$(request services 1)" 200:1,2
check booking_created "$(request valid 2 "${day}T07:00:00Z")" 201
check booking_service_and_status "$(val "SELECT CONCAT(service_id,':',status) FROM appointments WHERE appointment_date='$day 07:00:00'")" 1:pending
check invalid_service "$(request invalid-service 3 "${day}T08:00:00Z"):$(rows 08:00:00)" 422:0
check inactive_service "$(request inactive 4 "${day}T08:00:00Z"):$(rows 08:00:00)" 422:0
check past_date "$(request valid 5 '2000-01-01T00:00:00Z')" 422
check invalid_fields "$(request invalid 6 "${day}T08:00:00Z"):$(rows 08:00:00)" 422:0
check sequential_duplicates "$(request valid 7 "${day}T07:00:00Z"):$(rows 07:00:00)" 422:1
sql -e 'CREATE TRIGGER st05d_overlap BEFORE INSERT ON appointments FOR EACH ROW DO SLEEP(2)'
check concurrent_same_service "$(request same 8 "${day}T09:00:00Z"):$(rows 09:00:00)" 201,422:1
check concurrent_different_service "$(request across 9 "${day}T10:00:00Z"):$(rows 10:00:00)" 201,422:1
sql -e 'DROP TRIGGER st05d_overlap'
original=$(val "SELECT id FROM appointments WHERE appointment_date='$day 07:00:00'")
check cancellation "$(request cancel 10 "-" "$original"):$(val "SELECT status FROM appointments WHERE id=$original")" 200:cancelled
check rebooking "$(request valid 11 "${day}T07:00:00Z"):$(val "SELECT COUNT(*) FROM appointments WHERE appointment_date='$day 07:00:00' AND status IN ('pending','confirmed')")" 201:1
check conflicting_reactivation "$(request reopen 12 "-" "$original"):$(val "SELECT status FROM appointments WHERE id=$original")" 409:cancelled
check timezone_equivalence "$(request valid 13 "${day}T17:00:00+05:30"):$(request valid 14 "${day}T11:30:00Z"):$(rows 11:30:00)" 201:422:1
check timezone_required "$(request valid 15 "${day}T20:30:00"):$(rows 15:00:00)" 422:0
check invalid_calendar_date "$(request valid 16 '2097-02-30T18:30:00Z')" 422
sql -e "CREATE TRIGGER st05d_fail BEFORE INSERT ON next_mail_outbox FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ST05D simulated outbox failure'"
before=$(val 'SELECT COUNT(*) FROM next_mail_outbox')
check rollback "$(request valid 17 "${day}T12:00:00Z"):$(rows 12:00:00):$(val 'SELECT COUNT(*) FROM next_mail_outbox')" "503:0:$before"
sql -e 'DROP TRIGGER st05d_fail'
check lock_released_after_rollback "$(request valid 18 "${day}T12:00:00Z"):$(rows 12:00:00)" 201:1
check rate_limit "$(request rate 19 "$day")" 201,201,201,201,201,429
check unauthorized_management "$(request unauthorized 20 "-" "$original")" 401,401,401
check outbox_consistency "$(val "SELECT COUNT(*) FROM appointments a LEFT JOIN next_mail_outbox o ON o.record_id=a.id AND o.kind='request' HAVING COUNT(*)!=COUNT(DISTINCT a.id) OR COUNT(*)!=COUNT(o.id) OR SUM(o.attempts<>0 OR o.sent_at IS NOT NULL)>0")" ''
check outbox_no_orphans "$(val "SELECT COUNT(*) FROM next_mail_outbox o LEFT JOIN appointments a ON a.id=o.record_id WHERE o.kind<>'request' OR a.id IS NULL")" 0
sql -e 'DELETE FROM next_booking_mutex WHERE id=1'
check missing_mutex_fails_closed "$(request valid 21 "${day}T13:00:00Z"):$(rows 13:00:00)" 503:0
sql -e 'INSERT INTO next_booking_mutex (id) VALUES (1)'
docker rm -f "$peer" >/dev/null
start_app "$peer" 1
baseline=$(counts)
check read_only_no_writes "$(request readonly 22 "${day}T21:00:00Z" "$original"):$(counts):$(val "SELECT status FROM appointments WHERE id=$original")" "503,503:$baseline:cancelled"
printf 'TOTAL PASS=%d FAIL=%d\n' "$pass" "$fail"
test "$fail" -eq 0
