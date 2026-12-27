#!/usr/bin/env bash
set -euo pipefail
# The sample runner supplies the issuer through the environment. Keep it off argv.
base="$BI_URL/api/dashboards/$DASHBOARD"
post() {
  local path=$1 bearer=$2 body=$3
  shift 3
  printf 'Authorization: Bearer %s\n' "$bearer" |
    curl -q -sS --max-time 15 -H @- -H "Content-Type: application/json" \
      --data "$body" "$base/$path" "$@"
}
input=$(jq -nc --argjson grant "$GRANT" --arg origin "$APP_ORIGIN" \
  '{expiresIn:120,allowedOrigins:[$origin],rowFilters:[{field:"tenant",op:"eq",value:"acme"}],permissions:{analytics:$grant,filters:true}}')
session=$(post embed "$ISSUER" "$input" -f)
sid=$(jq -ec '{sessionId:.sessionId|strings}' <<<"$session")
revoke() { post embed/sessions/revoke "$ISSUER" "$sid" -f >/dev/null; }
trap revoke EXIT
token=$(jq -er '.token' <<<"$session")
viewer() { post "$1" "$token" "$2" -H "Origin: $APP_ORIGIN" "${@:3}"; }
query=$(viewer analytics/catalog '{}' -f | jq -ec 'select([.metrics[].id]==["revenue"])|{viewId,metrics:["revenue"],dimensions:["country"]}')
viewer analytics/query "$query" -f | jq -e '.truncated == false and ([.rows[]|{key:.country,value:(.revenue|tonumber)}]|from_entries)=={"GB":1400,"US":2600}' >/dev/null
revoke
trap - EXIT
test "$(viewer analytics/catalog '{}' -o /dev/null -w '%{http_code}')" = 403
echo 'curl · GB 1400 · US 2600 · revoked 403'
