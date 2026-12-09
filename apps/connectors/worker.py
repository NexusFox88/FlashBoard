"""One-shot private JSON worker. Credentials arrive only on stdin.

The caller must enforce wall-clock and output-byte limits and reap this process.
No listener, arbitrary SQL, pickles, or viewer-controlled code is accepted.
"""
import json
import logging
import os
import sys
from contextlib import redirect_stderr, redirect_stdout

MAX_REQUEST = 1024 * 1024
MAX_RESPONSE = 16 * 1024 * 1024


class InvalidRequest(Exception):
    pass


def parse_request(raw):
    try:
        request = json.loads(raw)
    except (ValueError, UnicodeError):
        raise InvalidRequest from None
    if not isinstance(request, dict) or type(request.get("version")) is not int or request["version"] != 1:
        raise InvalidRequest
    operation = request.get("operation")
    allowed = {"version", "operation"}
    if operation in ("test", "catalog"):
        allowed.add("credential")
        if not isinstance(request.get("credential"), str) or not request["credential"]:
            raise InvalidRequest
    elif operation != "inventory":
        raise InvalidRequest
    if operation == "catalog":
        allowed.add("schemas")
        schemas = request.get("schemas")
        if not isinstance(schemas, list) or not 1 <= len(schemas) <= 100:
            raise InvalidRequest
        if any(schema is not None and (not isinstance(schema, str) or len(schema) > 512) for schema in schemas):
            raise InvalidRequest
    if request.keys() - allowed:
        raise InvalidRequest
    return request


def dispatch(request):
    from runtime import application, catalog, connection

    with application():
        if request["operation"] == "inventory":
            from superset.db_engine_specs import get_available_engine_specs
            return {"connectors": sorted([
                {"engine": spec.engine, "drivers": sorted(drivers),
                 "upstreamClass": f"{spec.__module__}.{spec.__name__}"}
                for spec, drivers in get_available_engine_specs().items()
            ], key=lambda item: item["upstreamClass"])}
        with connection(request["credential"]) as (database, engine):
            if request["operation"] == "catalog":
                return catalog(database, engine, request["schemas"])
            with engine.connect():
                return {"ok": True}


def main():
    response = None
    try:
        raw = sys.stdin.buffer.read(MAX_REQUEST + 1)
        if len(raw) > MAX_REQUEST:
            raise InvalidRequest
        request = parse_request(raw)
        # Third-party warnings/errors can include secrets. Never transport logs.
        logging.disable(logging.CRITICAL)
        with open(os.devnull, "w") as sink, redirect_stdout(sink), redirect_stderr(sink):
            result = dispatch(request)
        response = {"version": 1, "result": result}
    except InvalidRequest:
        response = {"version": 1, "error": {"code": "INVALID_REQUEST"}}
    except Exception:
        response = {"version": 1, "error": {"code": "CONNECTOR_ERROR"}}
    encoded = json.dumps(response, allow_nan=False, separators=(",", ":")).encode()
    if len(encoded) > MAX_RESPONSE:
        encoded = b'{"version":1,"error":{"code":"RESULT_TOO_LARGE"}}'
    sys.stdout.buffer.write(encoded + b"\n")


if __name__ == "__main__":
    main()
