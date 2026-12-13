"""One-shot private JSON worker. Credentials arrive only on stdin.

The caller must enforce wall-clock and output-byte limits and reap this process.
No listener, pickles, or viewer-controlled code is accepted. The statement
operation is private compiler output, after server authorization and SQLGlot
validation; it must never be exposed as a public raw SQL endpoint.
"""
import json
import logging
import os
import sys
from pathlib import Path
from contextlib import redirect_stderr, redirect_stdout

from connector_errors import ConnectorSetupError
from response_encoding import encode_response, ResponseTooLarge

MAX_REQUEST = 1024 * 1024
MAX_RESPONSE = 16 * 1024 * 1024


class InvalidRequest(Exception):
    pass


def statement_failure_code(error):
    """Closed categories only; never transfer driver messages or query values."""
    from sqlalchemy.exc import DBAPIError
    if not isinstance(error, DBAPIError):
        return "CONNECTOR_ERROR"
    original = error.orig
    pgcode = getattr(original, "pgcode", None)
    if pgcode in ("42P01", "42703", "3D000", "3F000"):
        return "STATEMENT_SOURCE_CHANGED"
    if pgcode in ("42501", "25006") or getattr(original, "sqlite_errorname", None) in ("SQLITE_READONLY", "SQLITE_AUTH", "SQLITE_PERM"):
        return "STATEMENT_PERMISSION"
    if pgcode in ("42804", "42883", "42601", "22P02", "22003", "22012", "22007"):
        return "STATEMENT_INVALID_QUERY"
    if getattr(original, "sqlite_errorname", None) == "SQLITE_ERROR":
        return "STATEMENT_INVALID_QUERY"
    if type(original).__module__ == "_duckdb":
        if type(original).__name__ == "CatalogException":
            return "STATEMENT_SOURCE_CHANGED"
        if type(original).__name__ in ("BinderException", "ParserException", "ConversionException", "InvalidInputException", "OutOfRangeException"):
            return "STATEMENT_INVALID_QUERY"
    return "CONNECTOR_ERROR"


def parse_request(raw):
    try:
        request = json.loads(raw)
    except (ValueError, UnicodeError):
        raise InvalidRequest from None
    if not isinstance(request, dict) or type(request.get("version")) is not int or request["version"] != 1:
        raise InvalidRequest
    operation = request.get("operation")
    allowed = {"version", "operation"}
    if operation in ("test", "catalog", "execute", "statement"):
        allowed.add("credential")
        if not isinstance(request.get("credential"), str) or not request["credential"]:
            raise InvalidRequest
    elif operation != "inventory":
        raise InvalidRequest
    if operation == "statement":
        allowed.add("statement")
        from jsonschema import Draft202012Validator
        schema = json.loads(Path(__file__).with_name("statement.schema.json").read_text())
        payload = request.get("statement")
        if not Draft202012Validator(schema).is_valid(payload):
            raise InvalidRequest
        if len(payload["segments"]) != len(payload["values"]) + 1:
            raise InvalidRequest
        from math import isfinite
        if any(isinstance(value, float) and not isfinite(value) for value in payload["values"]):
            raise InvalidRequest
    if operation == "catalog":
        allowed.add("schemas")
        schemas = request.get("schemas")
        if not isinstance(schemas, list) or not 1 <= len(schemas) <= 100:
            raise InvalidRequest
        if any(schema is not None and (not isinstance(schema, str) or len(schema) > 512) for schema in schemas):
            raise InvalidRequest
    if operation == "execute":
        allowed.update(("query", "dataset", "authorizationFilters", "timeRangeBounds", "additionalTimeRangeBounds", "comparisonBounds", "calendarBuckets"))
        from jsonschema import Draft202012Validator
        schema = json.loads(Path(__file__).with_name("execute.schema.json").read_text())
        payload = {key: request[key] for key in ("query", "dataset", "authorizationFilters", "timeRangeBounds", "additionalTimeRangeBounds", "comparisonBounds", "calendarBuckets") if key in request}
        if not Draft202012Validator(schema).is_valid(payload):
            raise InvalidRequest
        if payload["query"]["datasetId"] != payload["dataset"]["id"]:
            raise InvalidRequest
        # Zod refinements are not represented in exported JSON Schema. Mirror
        # this execution boundary before a direct worker caller opens a source.
        if any(key in payload["query"] for key in ("semantic", "parameters")) or "sql" in payload["dataset"]:
            raise InvalidRequest
        if any("weekStart" in item and item["grain"] != "week" for item in payload["query"].get("timeDimensions", [])):
            raise InvalidRequest
        if ("comparison" in payload["query"]) != ("comparisonBounds" in payload):
            raise InvalidRequest
        if "comparison" in payload["query"] and not payload["query"].get("metrics"):
            raise InvalidRequest
        fill = bool(payload["query"].get("timeSeries"))
        if ("calendarBuckets" in payload) != (fill and "comparison" not in payload["query"]):
            raise InvalidRequest
        if fill:
            time = payload["query"].get("timeDimensions", [])
            window = payload["query"].get("comparison", {}).get("range") or payload["query"].get("timeRange")
            if len(time) != 1 or not payload["query"].get("metrics") or not window or time[0]["field"] != window["field"] or (window["type"] == "date" and time[0]["grain"] == "hour"):
                raise InvalidRequest
        try:
            from query import validate_window_metrics
            validate_window_metrics(payload["query"])
        except (ValueError, KeyError, TypeError):
            raise InvalidRequest from None
        ranges = ([payload["query"]["timeRange"]] if "timeRange" in payload["query"] else []) + payload["query"].get("timeRanges", [])
        if "comparison" in payload["query"]:
            comp = payload["query"]["comparison"]
            times = payload["query"].get("timeDimensions", [])
            series = payload["comparisonBounds"].get("series")
            if bool(times) != (comp.get("timeAlignment") == "position") or bool(times) != (series is not None):
                raise InvalidRequest
            if times and (len(times) != 1 or times[0]["field"] != comp["range"]["field"] or (comp["range"]["type"] == "date" and times[0]["grain"] == "hour")):
                raise InvalidRequest

            ranges.append(comp["range"])
            if isinstance(comp["baseline"], dict):
                ranges.append({**comp["range"], "range": comp["baseline"]})
        if any(item["type"] == "date" and item["range"]["kind"] in ("rolling", "instant") for item in ranges):
            raise InvalidRequest
        if ("timeRange" in payload["query"]) != ("timeRangeBounds" in payload):
            raise InvalidRequest
        if len(payload["query"].get("timeRanges", [])) != len(payload.get("additionalTimeRangeBounds", [])):
            raise InvalidRequest
        if len(payload["query"].get("timeRanges", [])) + int("timeRange" in payload["query"]) > 10:
            raise InvalidRequest
    if request.keys() - allowed:
        raise InvalidRequest
    return request


def dispatch(request):
    from runtime import application, catalog, connection

    with application():
        if request["operation"] == "inventory":
            from local_specs import inventory
            return {"connectors": inventory()}
        with connection(request["credential"], read_only=request["operation"] == "statement") as (database, engine):
            if request["operation"] == "statement":
                from runtime import execute_statement
                from values import normalize
                return normalize(execute_statement(engine, request["statement"]))
            if request["operation"] == "catalog":
                return catalog(database, engine, request["schemas"])
            if request["operation"] == "execute":
                from query import compile_query
                from runtime import execute_select
                from values import normalize
                statement = compile_query(request["query"], request["dataset"], request["authorizationFilters"], database.db_engine_spec, request.get("timeRangeBounds"), request.get("additionalTimeRangeBounds"), request.get("comparisonBounds"), request.get("calendarBuckets"))
                result = execute_select(engine, statement, {}, request["query"].get("limit", 1000))
                result["rowCount"] = len(result["rows"])
                return normalize(result)
            with engine.connect():
                return {"ok": True}


def main():
    response = None
    request = {}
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
        encoded = encode_response(response, MAX_RESPONSE)
    except ResponseTooLarge:
        response = {"version": 1, "error": {"code": "RESULT_TOO_LARGE"}}
    except InvalidRequest:
        response = {"version": 1, "error": {"code": "INVALID_REQUEST"}}
    except ConnectorSetupError as error:
        response = {"version": 1, "error": {"code": error.code}}
    except Exception as error:
        code = statement_failure_code(error) if request.get("operation") == "statement" else "CONNECTOR_ERROR"
        response = {"version": 1, "error": {"code": code}}
    if "error" in response:
        encoded = json.dumps(response, separators=(",", ":")).encode()
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.write(b"\n")


if __name__ == "__main__":
    main()
