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
  touch -t 200001010000 "$work/$slug/$f"
done
(cd "$work" && zip -X -q -0 "$out" "$slug"/commands.php "$slug"/flashboard-woocommerce.php "$slug"/report.js)
