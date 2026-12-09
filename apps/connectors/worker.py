"""One-shot private JSON worker. Credentials arrive only on stdin.

The caller must enforce wall-clock and output-byte limits and reap this process.
No listener, arbitrary SQL, pickles, or viewer-controlled code is accepted.
"""
import json
import logging
import os
import sys
from pathlib import Path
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
    if operation in ("test", "catalog", "execute"):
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
    if operation == "execute":
        allowed.update(("query", "dataset", "authorizationFilters"))
        from jsonschema import Draft202012Validator
        schema = json.loads(Path(__file__).with_name("execute.schema.json").read_text())
        payload = {key: request[key] for key in ("query", "dataset", "authorizationFilters") if key in request}
        if not Draft202012Validator(schema).is_valid(payload):
            raise InvalidRequest
        if payload["query"]["datasetId"] != payload["dataset"]["id"]:
            raise InvalidRequest
    if request.keys() - allowed:
        raise InvalidRequest
    return request


def dispatch(request):
    from runtime import application, catalog, connection

    with application():
        if request["operation"] == "inventory":
            from superset.db_engine_specs import get_available_engine_specs
            from sqlalchemy.engine import make_url
            entries = []
            for spec, drivers in get_available_engine_specs().items():
                schemes = set()
                for backend in {spec.engine, *getattr(spec, "engine_aliases", set())}:
                    for scheme in [backend, *[f"{backend}+{driver}" for driver in drivers]]:
                        try:
                            make_url(scheme + "://").get_dialect().dbapi()
                            schemes.add(scheme)
                        except Exception:
                            pass  # An upstream class is not proof of an installed dialect.
                entries.append({"engine": spec.engine, "drivers": sorted(drivers),
                                "schemes": sorted(schemes),
                                "upstreamClass": f"{spec.__module__}.{spec.__name__}"})
            return {"connectors": sorted(entries, key=lambda item: item["upstreamClass"])}
        with connection(request["credential"]) as (database, engine):
            if request["operation"] == "catalog":
                return catalog(database, engine, request["schemas"])
            if request["operation"] == "execute":
                from query import compile_query
                from runtime import execute_select
                from values import normalize
                statement = compile_query(request["query"], request["dataset"], request["authorizationFilters"], database.db_engine_spec)
                result = execute_select(engine, statement, {}, request["query"].get("limit", 1000))
                result["rowCount"] = len(result["rows"])
                return normalize(result)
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
        encoded = json.dumps(response, allow_nan=False, separators=(",", ":")).encode()
    except InvalidRequest:
        response = {"version": 1, "error": {"code": "INVALID_REQUEST"}}
    except Exception:
        response = {"version": 1, "error": {"code": "CONNECTOR_ERROR"}}
    if "error" in response:
        encoded = json.dumps(response, separators=(",", ":")).encode()
    if len(encoded) > MAX_RESPONSE:
        encoded = b'{"version":1,"error":{"code":"RESULT_TOO_LARGE"}}'
    sys.stdout.buffer.write(encoded + b"\n")


if __name__ == "__main__":
    main()
