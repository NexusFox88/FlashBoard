"""Private transport checks against real upstream worker subprocesses."""
import json
from base64 import b64decode
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest

WORKER = Path(__file__).with_name("worker.py")


def invoke(value):
    process = subprocess.run([sys.executable, str(WORKER)], input=json.dumps(value).encode(), capture_output=True, timeout=45)
    assert process.returncode == 0
    assert not process.stderr, "Worker must not emit upstream diagnostics"
    return json.loads(process.stdout)


class WorkerTests(unittest.TestCase):
    def test_unresolved_model_context_is_rejected_before_connection(self):
        request = {"version": 1, "operation": "execute", "credential": "must-not-open://source",
                   "dataset": {"id": "d", "name": "D", "connectionId": "c", "schema": "main", "table": "t", "columns": ["amount"]},
                   "authorizationFilters": []}
        for extension in ({"semantic": {"viewId": "v", "metrics": ["m"]}}, {"parameters": {}}):
            self.assertEqual(invoke({**request, "query": {"datasetId": "d", **extension}})["error"]["code"], "INVALID_REQUEST")

    def test_comparison_context_is_required_before_opening_source(self):
        period = {"field": "occurred", "type": "timestamp", "range": {"kind": "absolute", "start": "2026-03-01", "end": "2026-04-01"}}
        query = {"datasetId": "d", "metrics": [{"op": "count", "as": "n"}], "comparison": {"range": period, "baseline": "previous_period"}}
        bounds = {"current": {"start": "2026-03-01T00:00:00Z", "end": "2026-04-01T00:00:00Z"}, "previous": {"start": "2026-02-01T00:00:00Z", "end": "2026-03-01T00:00:00Z"}}
        request = {"version": 1, "operation": "execute", "credential": "must-not-open://source",
                   "dataset": {"id": "d", "name": "D", "connectionId": "c", "schema": "main", "table": "t", "columns": ["occurred"]},
                   "authorizationFilters": []}
        for extension in (
            {"query": query},
            {"query": {"datasetId": "d"}, "comparisonBounds": bounds},
            {"query": {**query, "metrics": []}, "comparisonBounds": bounds},
            {"query": {**query, "timeDimensions": [{"field": "occurred", "grain": "day", "as": "day"}]}, "comparisonBounds": bounds},
        ):
            self.assertEqual(invoke({**request, **extension})["error"]["code"], "INVALID_REQUEST")

    def test_calendar_fill_requires_resolved_buckets_and_matching_time(self):
        window = {"field":"occurred","type":"timestamp","range":{"kind":"absolute","start":"2026-03-01","end":"2026-03-06"}}
        query = {"datasetId":"d","metrics":[{"op":"count","as":"n"}],"timeSeries":{"fill":"calendar"},"timeRange":window,"timeDimensions":[{"field":"occurred","grain":"day","as":"day"}]}
        request = {"version":1,"operation":"execute","credential":"must-not-open://source","dataset":{"id":"d","name":"D","connectionId":"c","schema":"main","table":"t","columns":["occurred"]},"authorizationFilters":[],"timeRangeBounds":{"start":"2026-03-01T00:00:00Z","end":"2026-03-06T00:00:00Z"}}
        for extension in ({"query":query}, {"query":{**query,"timeDimensions":[]},"calendarBuckets":[]}, {"query":{**query,"timeDimensions":[{"field":"other","grain":"day","as":"day"}]},"calendarBuckets":[]}):
            self.assertEqual(invoke({**request,**extension})["error"]["code"],"INVALID_REQUEST")

    def test_unsafe_window_metrics_are_rejected_before_connection(self):
        period = {"field":"occurred","type":"timestamp","range":{"kind":"absolute","start":"2026-03-01","end":"2026-03-06"}}
        request = {"version":1,"operation":"execute","credential":"must-not-open://source",
                   "dataset":{"id":"d","name":"D","connectionId":"c","schema":"main","table":"t","columns":["occurred"]},"authorizationFilters":[],
                   "timeRangeBounds":{"start":"2026-03-01T00:00:00Z","end":"2026-03-06T00:00:00Z"},"calendarBuckets":[]}
        query = {"datasetId":"d","metrics":[{"op":"count_distinct","field":"occurred","as":"n"}],"timeSeries":{"fill":"calendar"},"timeRange":period,"timeDimensions":[{"field":"occurred","grain":"day","as":"day"}]}
        for window in [{"op":"running_sum","field":"n","as":"unsafe"},{"op":"moving_average","field":"n","as":"avg","periods":2,"minPeriods":3},{"op":"moving_average","field":"missing","as":"avg","periods":2}]:
            self.assertEqual(invoke({**request,"query":{**query,"windowMetrics":[window]}})["error"]["code"],"INVALID_REQUEST")

    def test_invalid_envelopes(self):
        for request in ([], {"version": 2, "operation": "inventory"},
                        {"version": 1, "operation": "sql", "sql": "DELETE FROM sales"},
                        {"version": 1, "operation": "inventory", "credential": "secret"},
                        {"version": 1, "operation": "catalog", "credential": "secret", "schemas": []}):
            self.assertEqual(invoke(request)["error"]["code"], "INVALID_REQUEST")

    def test_week_start_requires_a_week_before_opening_source(self):
        response = invoke({"version": 1, "operation": "execute", "credential": "must-not-open://source",
                           "dataset": {"id": "d", "name": "D", "connectionId": "c", "schema": "main", "table": "t", "columns": ["occurred"]},
                           "query": {"datasetId": "d", "timeDimensions": [{"field": "occurred", "grain": "day", "as": "day", "weekStart": 7}]},
                           "authorizationFilters": []})
        self.assertEqual(response["error"]["code"], "INVALID_REQUEST")

    def test_real_catalog(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.db"
            with sqlite3.connect(path) as database:
                database.execute("CREATE TABLE sales (tenant TEXT, amount INTEGER)")
            credential = f"sqlite:///{path}"
            request = {"version": 1, "operation": "test", "credential": credential}
            self.assertEqual(invoke(request)["result"], {"ok": True})
            result = invoke({**request, "operation": "catalog", "schemas": [None]})
            self.assertEqual(result["result"]["tables"][0]["name"], "sales")

    def test_unresolved_calendar_is_rejected_before_opening_source(self):
        response = invoke({"version": 1, "operation": "execute", "credential": "must-not-open://source",
                           "dataset": {"id": "d", "name": "D", "connectionId": "c", "schema": "main", "table": "t", "columns": ["occurred"]},
                           "query": {"datasetId": "d", "timeRange": {"field": "occurred", "type": "timestamp", "range": {"kind": "relative", "unit": "day", "count": 1}}},
                           "authorizationFilters": []})
        self.assertEqual(response["error"]["code"], "INVALID_REQUEST")

    def test_rolling_date_column_is_rejected_before_opening_source(self):
        response = invoke({"version": 1, "operation": "execute", "credential": "must-not-open://source",
                           "dataset": {"id": "d", "name": "D", "connectionId": "c", "schema": "main", "table": "t", "columns": ["occurred"]},
                           "query": {"datasetId": "d", "timeRange": {"field": "occurred", "type": "date", "range": {"kind": "rolling", "unit": "hour", "count": 24}}},
                           "timeRangeBounds": {"start": "2026-03-08T05:00:00Z", "end": "2026-03-09T05:00:00Z"}, "authorizationFilters": []})
        self.assertEqual(response["error"]["code"], "INVALID_REQUEST")

    def test_binary_query_crosses_private_json_boundary(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.db"
            payload = bytes(range(256))
            with sqlite3.connect(path) as database:
                database.execute("CREATE TABLE binary_fixture (payload BLOB)")
                database.execute("INSERT INTO binary_fixture VALUES (?)", (payload,))
            response = invoke({
                "version": 1, "operation": "execute", "credential": f"sqlite:///{path}",
                "dataset": {"id": "binary", "name": "Binary fixture", "connectionId": "fixture", "schema": "main", "table": "binary_fixture", "columns": ["payload"]},
                "query": {"datasetId": "binary"}, "authorizationFilters": [],
            })
            self.assertEqual(response['result']['rowCount'], 1)
            self.assertEqual(b64decode(response['result']['rows'][0]['payload'], validate=True), payload)

    def test_additional_calendar_bounds_must_match_before_connection(self):
        period = {"field": "occurred", "type": "date", "range": {"kind": "absolute", "start": "2026-03-01", "end": "2026-04-01"}}
        bounds = {"start": "2026-03-01", "end": "2026-04-01"}
        request = {"version": 1, "operation": "execute", "credential": "must-not-open://source",
                   "dataset": {"id": "d", "name": "D", "connectionId": "c", "schema": "main", "table": "t", "columns": ["occurred"]},
                   "authorizationFilters": []}
        for query, extra in [
            ({"timeRanges": [period]}, {}),
            ({}, {"additionalTimeRangeBounds": [bounds]}),
            ({"timeRange": period, "timeRanges": [period] * 10}, {"timeRangeBounds": bounds, "additionalTimeRangeBounds": [bounds] * 10}),
        ]:
            with self.subTest(query=query):
                response = invoke({**request, "query": {"datasetId": "d", **query}, **extra})
                self.assertEqual(response["error"]["code"], "INVALID_REQUEST")

    def test_driver_error_redacted(self):
        response = invoke({"version": 1, "operation": "test", "credential": "nonexistent://private-user:private-password@private-host/db"})
        self.assertEqual(response, {"version": 1, "error": {"code": "CONNECTOR_NOT_FOUND"}})

    def test_missing_driver_is_distinct_and_redacted(self):
        response = invoke({"version": 1, "operation": "test", "credential": "postgresql+notinstalled://private-user:private-password@private-host/db"})
        self.assertEqual(response, {"version": 1, "error": {"code": "DRIVER_UNAVAILABLE"}})

    def test_database_open_failure_stays_generic(self):
        with tempfile.TemporaryDirectory() as directory:
            credential = f"sqlite:///{directory}/missing-private-directory/private-password.db"
            response = invoke({"version": 1, "operation": "test", "credential": credential})
            self.assertEqual(response, {"version": 1, "error": {"code": "CONNECTOR_ERROR"}})

    def test_inventory(self):
        entries = invoke({"version": 1, "operation": "inventory"})["result"]["connectors"]
        engines = {entry["engine"] for entry in entries if entry["drivers"]}
        self.assertTrue({"sqlite", "duckdb", "postgresql"} <= engines)


if __name__ == "__main__":
    unittest.main()
