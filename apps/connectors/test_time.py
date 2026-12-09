"""Real upstream grain semantics; fixtures use explicit UTC wall-clock values."""
import tempfile
import unittest
from datetime import date, datetime
from sqlalchemy import create_engine, text
from runtime import application, connection, execute_select
from query import compile_query


def stamp(value):
    if isinstance(value, (datetime, date)):
        value = value.isoformat()
    return str(value).replace("T", " ")[:19]


class TimeTests(unittest.TestCase):
    def test_six_grains_and_monday_week(self):
        expected = {
            "hour": ["2026-01-04 23:00:00", "2026-01-05 00:00:00", "2026-04-01 01:00:00"],
            "day": ["2026-01-04 00:00:00", "2026-01-05 00:00:00", "2026-04-01 00:00:00"],
            "week": ["2025-12-29 00:00:00", "2026-01-05 00:00:00", "2026-03-30 00:00:00"],
            "month": ["2026-01-01 00:00:00", "2026-04-01 00:00:00"],
            "quarter": ["2026-01-01 00:00:00", "2026-04-01 00:00:00"],
            "year": ["2026-01-01 00:00:00"],
        }
        with tempfile.TemporaryDirectory() as home, application():
            for backend in ("sqlite", "duckdb"):
                uri = f"{backend}:///{home}/{backend}.db"
                setup = create_engine(uri)
                try:
                    with setup.begin() as opened:
                        opened.execute(text("CREATE TABLE events (occurred TIMESTAMP, amount INTEGER, tenant VARCHAR)"))
                        opened.execute(text("INSERT INTO events VALUES (:occurred, :amount, :tenant)"), [
                            {"occurred": "2026-01-04 23:59:59", "amount": 1, "tenant": "alpha"},
                            {"occurred": "2026-01-05 00:00:00", "amount": 2, "tenant": "alpha"},
                            {"occurred": "2026-04-01 01:22:33", "amount": 4, "tenant": "alpha"},
                            {"occurred": None, "amount": 8, "tenant": "alpha"},
                            {"occurred": "2026-01-05 00:00:00", "amount": 999, "tenant": "beta"},
                        ])
                finally:
                    setup.dispose()
                with connection(uri) as (database, engine):
                    for grain, buckets in expected.items():
                        with self.subTest(backend=backend, grain=grain):
                            query = {"timeDimensions": [{"field": "occurred", "grain": grain, "as": "bucket"}], "metrics": [{"field": "amount", "op": "sum", "as": "total"}], "orderBy": [{"field": "bucket", "direction": "asc", "nulls": "last"}]}
                            dataset = {"schema": "main", "table": "events", "columns": ["occurred", "amount", "tenant"]}
                            statement = compile_query(query, dataset, [{"field": "tenant", "op": "eq", "value": "alpha"}], database.db_engine_spec)
                            rows = execute_select(engine, statement, {})["rows"]
                            self.assertEqual([stamp(row["bucket"]) for row in rows[:-1]], buckets)
                            self.assertIsNone(rows[-1]["bucket"])
                            self.assertEqual(rows[-1]["total"], 8)
                            self.assertEqual(sum(row["total"] for row in rows), 15)


if __name__ == "__main__":
    unittest.main()
