#!/usr/bin/env bash
set -euo pipefail
umask 077
out=${1:?Provide a new private staging directory}
key=${2:?Provide a separate private key file outside the backup directory}
src="$HOME/server-data/sasta-tengo/media"
test ! -e "$out"
test ! -e "$key"
case "$key" in "$out"/*) echo 'Key must be stored separately' >&2; exit 1;; esac
mkdir -m700 -- "$out"
( set -o noclobber; openssl rand -hex 48 > "$key" )
encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$key" -out "$out/$1"; }
docker exec shiv-master-mysql sh -ec 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysqldump -uroot --single-transaction --quick --skip-lock-tables --no-tablespaces --set-gtid-purged=OFF --routines --events --triggers --hex-blob shiv_master_local' |
  gzip -c | encrypt local.sql.gz.enc
tar --acls --xattrs -C "$src" -cf - . | gzip -c | encrypt media.tar.gz.enc
docker inspect serveros-sasta-tengo-app-1 | gzip -c | encrypt studio-runtime.json.gz.enc
git show HEAD:compose.yaml | gzip -c | encrypt repository-compose.yaml.gz.enc
(
  cd "$out"
  sha256sum local.sql.gz.enc media.tar.gz.enc studio-runtime.json.gz.enc repository-compose.yaml.gz.enc > SHA256SUMS
  sha256sum -c SHA256SUMS
)
for f in local.sql.gz.enc media.tar.gz.enc studio-runtime.json.gz.enc repository-compose.yaml.gz.enc; do
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$key" -in "$out/$f" | gzip -t
done
echo 'Encrypted local backup checks passed'
