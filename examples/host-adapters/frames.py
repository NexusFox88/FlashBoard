"""Server-side issuer shared by the FastAPI and Django routes."""
import json
import os
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def issue(tenant):
    base = os.environ["BI_URL"]
    url = base + "/api/dashboards/" + os.environ["DASHBOARD"] + "/embed"
    body = {"expiresIn": 120, "allowedOrigins": [base], "permissions": {},
            "rowFilters": [{"field": "tenant", "op": "eq", "value": tenant}]}
    request = Request(url, json.dumps(body).encode(), {
        "Authorization": "Bearer " + os.environ["ISSUER"],
        "Content-Type": "application/json",
    })
    with build_opener(NoRedirect).open(request, timeout=10) as response:
        frame = json.load(response)["url"]
    if urlsplit(frame)[:2] != urlsplit(base)[:2]:
        raise ValueError("Unexpected renderer")
    return {"url": frame}
