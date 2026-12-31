#!/usr/bin/env bash
set -euo pipefail
umask 077
for cmd in pg_ctl psql createdb initdb node npm curl tar; do
  command -v "$cmd" >/dev/null || { echo "Missing $cmd" >&2; exit 1; }
done
cd "$(dirname "$0")"
source_dir="$PWD"
base="$(mktemp -d /tmp/fb-app.XXXXXX)"
echo "Project and test output in $base"
cd "$base"
curl -fsSL --retry 2 https://codeload.github.com/nextjs/saas-starter/tar.gz/6e33e58b1e553a41fe22e6b941a7229a002de361 -o starter.tar.gz
node -e 'const bytes=require("fs").readFileSync("starter.tar.gz"); if(require("crypto").createHash("sha256").update(bytes).digest("hex")!=="64c88ceb9e90d1f8621378325925073e314c75455744b873a10ee0523e1b3e18")throw Error("Unexpected starter archive")'
mkdir app
tar -xzf starter.tar.gz --strip-components 1 -C app
rm app/pnpm-lock.yaml
cp -R "$source_dir/overlay/." app/
(cd app && npm ci --ignore-scripts --legacy-peer-deps --no-audit --no-fund && node node_modules/playwright/cli.js install chromium)

for cmd in pg_ctl psql createdb initdb node curl;do command -v "$cmd" >/dev/null; done
[ -f app/node_modules/next/dist/bin/next ] && [ -f app/node_modules/playwright/index.mjs ] || { echo 'Read README.md for dependencies first';exit 1; }
test ! -e app/.env && test ! -e app/.env.local || { echo "Use a clean copy, with no .env files";exit 1; }
unset PGDATABASE PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD DATABASE_URL DIRECT_URL
PGHOST="$(mktemp -d /tmp/fb-pg.XXXXXX)"
export PGHOST PGPORT=56981 PGUSER=local_only PGDATABASE=activity_comparison
export POSTGRES_URL=postgresql:///activity_comparison NEXT_TELEMETRY_DISABLED=1 STRIPE_SECRET_KEY=sk_test_synthetic
export AUTH_SECRET="$(node -p 'require("crypto").randomBytes(32).toString("hex")')"
export FIXTURE_PASS="$(node -p 'require("crypto").randomBytes(16).toString("hex")')"
OUT="$(mktemp -d "$base/out.XXXXXX")"
export OUT
echo "Results in $OUT"
if curl --noproxy "*" --max-time 1 -s -o /dev/null http://127.0.0.1:36971;then echo 'Local port 36971 already in use';exit 1;fi
export CLUSTER_PATH="$(cd "$PGHOST" && pwd -P)/data"
initdb -D "$CLUSTER_PATH" --auth-local=trust --auth-host=reject -U "$PGUSER" --no-locale --encoding=UTF8 >"$OUT/cluster.log"
cleanup(){
 if [ -n "${pid:-}" ];then kill -TERM "$pid" 2>/dev/null || true; wait "$pid" || true;fi
 pg_ctl -D "$CLUSTER_PATH" -w stop -m fast
 if [[ "$PGHOST" == /tmp/fb-pg.?????? ]];then rm -r -- "$PGHOST";fi
}
pg_ctl -D "$CLUSTER_PATH" -l "$OUT/pg.log" -o "-h '' -k $PGHOST -p $PGPORT -c log_parameter_max_length=0" -w start
trap cleanup EXIT
createdb activity_comparison
cd app
psql -X -v ON_ERROR_STOP=1 -f lib/db/migrations/0000_soft_the_anarchist.sql >"$OUT/migration.log"
hash="$(node -p 'require("bcryptjs").hashSync(process.env.FIXTURE_PASS,8)')"
psql -X -v ON_ERROR_STOP=1 -v hash="$hash" -f "$source_dir/seed.sql"
node node_modules/next/dist/bin/next dev -H 127.0.0.1 -p 36971 >"$OUT/app.log" 2>&1 &
pid=$!
cd "$OUT"
for i in {1..60};do
 kill -0 "$pid"
 if curl --noproxy "*" --max-time 10 -fs -o /dev/null http://127.0.0.1:36971/sign-in;then break;fi
 sleep 1
done
node "$base/app/check.mjs"
node "$source_dir/stats.mjs"
