#!/usr/bin/env bash
set -euo pipefail
here=$PWD
base=$RUNNER_TEMP
zip="$base/flashboard-jsm.zip"
bash package.sh "$zip"
cd "$base"
if [[ "$CHECK_PUBLIC_ZIP" = true ]]; then
  url=https://github.com/NexusFox88/FlashBoard/releases/download/jsm-v0.1.0
  curl --retry 4 -fsSL "$url/SHA256SUMS" -o SHA256SUMS
  curl --retry 4 -fsSL "$url/flashboard-jsm.zip" -o public.zip
  cmp public.zip "$zip"
  sha256sum -c SHA256SUMS
  zip=public.zip
fi
unzip -q "$zip"
cd flashboard-jsm
npm ci --ignore-scripts --no-fund --no-audit
npm test
echo '{"origin":"https://bi.example.com"}' >portal.json
npm run build
./node_modules/.bin/esbuild src/index.js --bundle --platform=node --outfile="$base/resolver.cjs"
mkdir "$base/checks"
cp "$here/tests/portal.mjs" "$base/checks/"
cd "$base/checks"
npm init -y >/dev/null
npm install --ignore-scripts --no-fund --no-audit @forge/manifest@13.11.0 tslib@2.9.1 playwright@1.65.2
./node_modules/.bin/playwright install chromium
node -e '
const {validate}=require("@forge/manifest");
process.chdir("../flashboard-jsm");
validate().then(r=>{if (!r.success||r.errors.length){console.error(r.errors);process.exitCode=1;}})
'
export ADMIN_TOKEN=$(openssl rand -hex 32)
export FLASHBOARD_ORIGIN=http://127.0.0.1:4170
export SNAPSHOT_PATH="$base/snapshots/jsm.sqlite"
mkdir -m 755 "$base/snapshots"
docker run --rm -d --network host --name jsm-analytics \
  --mount "type=bind,source=$base/snapshots,target=$base/snapshots,readonly" \
  -e ADMIN_TOKEN -e TOKEN_SECRET="$(openssl rand -hex 32)" -e CONNECTION_KEY="$(openssl rand -base64 32)" \
  -e PUBLIC_APP_URL="$FLASHBOARD_ORIGIN" -e EMBED_PARENT_ORIGINS='["http://127.0.0.1:4170"]' \
  ghcr.io/nexusfox88/flashboard@sha256:0a4ec43117342c22da6e8b7813b5934fc13e7cec07058247c0878f226734b29d
trap 'docker stop jsm-analytics >/dev/null || true' EXIT
curl --retry 15 --retry-connrefused --retry-delay 1 -fsS "$FLASHBOARD_ORIGIN/api/health" >/dev/null
node portal.mjs "$base/flashboard-jsm"
