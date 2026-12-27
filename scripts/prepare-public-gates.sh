#!/usr/bin/env bash
# Materialize only the test drivers, public npm packages and unmodified GHCR runtime.
set -euo pipefail
umask 077
v=${1:?Supply 0.5.0, 0.6.0, 0.7.0 or 0.8.1}
case "$v" in
  0.5.0|0.6.0|0.7.0|0.8.0|0.8.1) ;;
  *) echo "Unsupported replay version" >&2; exit 1 ;;
esac
sha=${2:-$(git rev-parse "v$v^{commit}")}
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
test "$(git show "$sha:package.json" |node -p "JSON.parse(require('fs').readFileSync(0)).version")" = "$v"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/fb-public-$v.XXXXXXXX")
tmp=$(cd "$tmp" && pwd)
echo "Replay directory $tmp"
export DOCKER_HOST=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}
export DOCKER_CONFIG="$tmp/docker" npm_config_cache="$tmp/npm-cache" npm_config_registry=https://registry.npmjs.org
mkdir "$DOCKER_CONFIG"
if [ -d "$HOME/.docker/cli-plugins" ]; then ln -s "$HOME/.docker/cli-plugins" "$DOCKER_CONFIG/cli-plugins";fi
digest=$(docker buildx imagetools inspect ghcr.io/nexusfox88/flashboard:$v-native |awk '$1=="Digest:" {print $2}')
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
image=ghcr.io/nexusfox88/flashboard@$digest
docker pull "$image"
revision=$(docker inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
node --input-type=module -e 'import {matchesBuild} from "./scripts/release-revisions.mjs";if (!matchesBuild(...process.argv.slice(1))) process.exit(1)' "$v" "$sha" "$revision"
test "$(docker inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.version"}}')" = "$v"
printf "%s\n%s\n" "$sha" "$digest" >"$tmp/origin.txt"
cid=$(docker create "$image")
trap 'docker rm "$cid" >/dev/null' EXIT
mkdir -p "$tmp/apps" "$tmp/packages" "$tmp/scripts"
for dir in apps/server apps/playground apps/connectors apps/sql scripts/backup.mjs scripts/metadata.mjs scripts/patch-mysql2.mjs;do docker cp "$cid:/app/$dir" "$tmp/$dir";done
files="tests/project-release-fixture.mjs tests/g11 tests/acceptance-matrix.test.mjs tests/acceptance.test.mjs tests/browser/acceptance.spec.mjs tests/browser/query-diagnostics.spec.mjs tests/browser/recovery.spec.mjs playwright.config.mjs tests/fixture.sql tests/postgres-result-budget.sql docs/acceptance/g11-workload.sql docs/acceptance/g11-query-cost.sql scripts/embedded-load.mjs scripts/observe-query-cost.mjs scripts/rehearse-acceptance.mjs scripts/acceptance-evidence.mjs skills/flashboard/SKILL.md"
case "$v" in
  0.7.0|0.8.0|0.8.1) files="$files tests/g14" ;;
esac
if [[ "$v" == 0.8.* ]]; then
  files="$files tests/point-trace.test.mjs tests/browser/point-details.spec.mjs"
fi
if [ "$v" != 0.5.0 ];then files="$files tests/g12 examples/metric-review scripts/check-viewer-size.mjs tests/viewer-sdk.test.mjs tests/g13 examples/next-postgres/provision.mjs examples/next-postgres/app/api/viewer/route.js examples/next-postgres/next.config.mjs";fi
git archive "$sha" $files |tar xf - -C "$tmp"
git show "$sha:package.json" >"$tmp/pkg.json"
git show "$sha:package-lock.json" >"$tmp/lock.json"
# This driver selects registry packages instead of workspace tarballs.
if [ "$v" = 0.6.0 ]; then cp tests/g13/prepare.mjs "$tmp/tests/g13/prepare.mjs";fi
cd "$tmp"
node --input-type=module <<'JS'
import fs from 'node:fs'
const p=JSON.parse(fs.readFileSync('pkg.json')),lock=JSON.parse(fs.readFileSync('lock.json'))
const deps={...p.dependencies,...JSON.parse(fs.readFileSync('apps/server/package.json')).dependencies}
for(const key of ['@modelcontextprotocol/client','@playwright/test','esbuild','vite'])deps[key]=p.devDependencies[key]
for(const key in deps)deps[key]=lock.packages['node_modules/'+key].version
for(const name of ['cli','react','client','schema'])deps['@flash_board/'+name]=p.version
fs.writeFileSync('package.json',JSON.stringify({name:'registry-acceptance',private:true,type:'module',dependencies:deps}))
JS
npm install --no-audit --no-fund --prefer-online
node scripts/patch-mysql2.mjs
ln -s ../node_modules/@flash_board/cli packages/cli
node --input-type=module <<'JS'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const lock=JSON.parse(fs.readFileSync('package-lock.json')),p=JSON.parse(fs.readFileSync('pkg.json'))
for(const name of ['cli','react','client','schema']){
 const pkg=lock.packages['node_modules/@flash_board/'+name]
 assert.equal(pkg.version,p.version);assert.ok(pkg.resolved.startsWith('https://registry.npmjs.org/'));console.log(name,pkg.version,pkg.integrity)
}
JS
node --input-type=module -e 'await import("./apps/server/dist/index.js")'
test ! -d apps/server/src
test ! -d packages/cli/src
node_modules/.bin/flashboard help >/dev/null
echo "Verified registry installation at $tmp"
