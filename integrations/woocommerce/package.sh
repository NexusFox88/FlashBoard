#!/usr/bin/env bash
set -euo pipefail
out=${1:?Supply a new output ZIP path}
[[ "$out" = /* ]] || out="$PWD/$out"
[[ ! -e "$out" ]] || { echo 'Use a new output path.' >&2; exit 1; }
cd "$(dirname "$0")"
export TZ=UTC
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
slug=flashboard-woocommerce
mkdir "$work/$slug"
for f in flashboard-woocommerce.php commands.php report.js; do
  install -m 0644 "$slug/$f" "$work/$slug/$f"
done
install -m 0644 ../../LICENSE "$work/$slug/LICENSE"
install -m 0644 README.md "$work/$slug/README.md"
install -m 0644 README.zh-CN.md "$work/$slug/README.zh-CN.md"
touch -t 200001010000 "$work/$slug/"*
(cd "$work" && zip -X -q -0 "$out" "$slug"/LICENSE "$slug"/README.md "$slug"/README.zh-CN.md "$slug"/commands.php "$slug"/flashboard-woocommerce.php "$slug"/report.js)
