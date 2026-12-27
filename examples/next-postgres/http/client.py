"""Exercise the sample dashboard with Python 3. No third-party client required."""
import json
import os
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


env = os.environ
base = env["BI_URL"] + "/api/dashboards/" + env["DASHBOARD"]
origin = env["APP_ORIGIN"]
issuer = env["ISSUER"]
http = build_opener(NoRedirect)


def post(path, token, body, viewer=False):
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
    if viewer:
        headers["Origin"] = origin
    req = Request(base + path, json.dumps(body).encode(), headers)
    with http.open(req, timeout=15) as response:
        return json.load(response)


session = post("/embed", issuer, {
    "expiresIn": 120, "allowedOrigins": [origin],
    "rowFilters": [{"field": "tenant", "op": "eq", "value": "acme"}],
    "permissions": {"filters": True, "analytics": json.loads(env["GRANT"])},
})
token = session["token"]
try:
    catalog = post("/analytics/catalog", token, {}, True)
    if [m["id"] for m in catalog["metrics"]] != ["revenue"]:
        raise RuntimeError("Unexpected scope")
    result = post("/analytics/query", token, {
        "viewId": catalog["viewId"], "metrics": ["revenue"], "dimensions": ["country"],
    }, True)
    if result["truncated"] or {r["country"]: int(r["revenue"]) for r in result["rows"]} != {"GB": 1400, "US": 2600}:
        raise RuntimeError("Unexpected totals")
finally:
    post("/embed/sessions/revoke", issuer, {"sessionId": session["sessionId"]})
try:
    post("/analytics/catalog", token, {}, True)
except HTTPError as error:
    if error.code != 403:
        raise
else:
    raise RuntimeError("Revoked viewer still has access")
print("Python · GB 1400 · US 2600 · revoked 403")
