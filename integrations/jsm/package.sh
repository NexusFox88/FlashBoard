#!/usr/bin/env bash
set -euo pipefail
out=${1:?Provide a new output path}
[[ "$out" = /* ]] || out="$PWD/$out"
[[ ! -e "$out" ]] || exit 1
cd "$(dirname "$0")"
export TZ=UTC LC_ALL=C
stage=$(mktemp -d)
slug=flashboard-jsm
mkdir -p "$stage/$slug/"{src,ui,tests}
files=(LICENSE README.md README.zh-CN.md .gitignore package.json package-lock.json manifest.template.yml operator.mjs build.mjs src/index.js src/report.mjs ui/index.html ui/index.js ui/report.css ui/screen.mjs tests/report.test.mjs)
for f in "${files[@]}"; do
  install -m 0644 "$f" "$stage/$slug/$f"
  touch -t 200001010000 "$stage/$slug/$f"
done
(cd "$stage" && zip -0 -X -q "$out" "${files[@]/#/$slug/}")
for f in "${files[@]}"; do unlink "$stage/$slug/$f"; done
rmdir "$stage/$slug/"{src,ui,tests} "$stage/$slug" "$stage"
