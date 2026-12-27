import os
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from frames import issue

router = APIRouter()


@router.post("/reports/session")
def session(request: Request):
    headers = {"Cache-Control": "private, no-store"}
    if request.headers.get("origin") != os.environ["APP_ORIGIN"]:
        return JSONResponse({}, 403, headers=headers)
    tenant = getattr(request.state, "report_tenant", None)
    if not tenant:
        return JSONResponse({}, 401, headers=headers)
    try:
        return JSONResponse(issue(tenant), headers=headers)
    except (OSError, ValueError, KeyError):
        return JSONResponse({}, 502, headers=headers)
