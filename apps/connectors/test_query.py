"""Cross-engine structured-query semantics with real upstream connectors."""
import tempfile
import unittest
from sqlalchemy import create_engine, text
from runtime import application, connection, execute_select
from query import compile_query


class QueryTests(unittest.TestCase):
    def test_shared_query_semantics(self):
        with tempfile.TemporaryDirectory() as home, application():
            for backend in ("sqlite", "duckdb"):
                with self.subTest(backend=backend):
                    uri = f"{backend}:///{home}/{backend}.db"
                    setup = create_engine(uri)
                    try:
                        with setup.begin() as opened:
                            opened.execute(text("CREATE TABLE sales (tenant VARCHAR, country VARCHAR, amount INTEGER, happened TIMESTAMP)"))
                            opened.execute(text("INSERT INTO sales VALUES (:tenant, :country, :amount, '2026-02-02 12:00:00')"), [
                                {"tenant": "alpha", "country": "US", "amount": 7},
                                {"tenant": "alpha", "country": "CN", "amount": 3},
                                {"tenant": "alpha", "country": None, "amount": 2},
                                {"tenant": "beta", "country": "US", "amount": 999},
                            ])
                            opened.execute(text("CREATE TABLE labels (tenant VARCHAR, country VARCHAR, title VARCHAR)"))
                            opened.execute(text("INSERT INTO labels VALUES ('alpha','US','Allowed'), ('beta','US','Private')"))
                    finally:
                        setup.dispose()
                    with connection(uri) as (database, engine):
                        dataset = {"schema": "main", "table": "sales", "columns": ["tenant", "country", "amount", "happened"]}
                        policy = [{"field": "tenant", "op": "eq", "value": "alpha"}]
                        def run(query, definition=dataset, policies=policy):
                            statement = compile_query(query, definition, policies, database.db_engine_spec)
                            return execute_select(engine, statement, {}, query.get("limit", 1000))
                        total = {"metrics": [{"op": "sum", "field": "amount", "as": "total"}]}
                        self.assertEqual(run(total)["rows"], [{"total": 12}])
                        # An OR containing beta must remain beneath mandatory alpha.
                        disjunction = {"any": [{"field": "tenant", "op": "eq", "value": "beta"}, {"field": "country", "op": "eq", "value": "US"}]}
                        self.assertEqual(run({**total, "where": disjunction})["rows"], [{"total": 7}])
                        self.assertEqual(run({**total, "filters": [{"field": "tenant", "op": "eq", "value": "alpha' OR 1=1 --"}]})["rows"], [{"total": None}])
                        for op, values, expected in (("in", [None], 2), ("not_in", ["US"], 5), ("not_in", ["US", None], 3), ("not_in", [], 12)):
                            self.assertEqual(run({**total, "filters": [{"field": "country", "op": op, "value": values}]})["rows"], [{"total": expected}])
                        ratio = {"metrics": [
                            {"op": "sum", "field": "amount", "as": "us", "filters": [{"field": "country", "op": "eq", "value": "US"}]},
                            {"op": "sum", "field": "amount", "as": "total"}],
                            "ratios": [{"numerator": "us", "denominator": "total", "as": "share"}],
                            "aggregateFilters": [{"field": "share", "op": "gt", "value": 0.5}]}
                        self.assertAlmostEqual(float(run(ratio)["rows"][0]["share"]), 7/12)
                        calculated = {**ratio, "calculations": [
                            {"as": "remaining", "op": "subtract", "left": {"metric": "total"}, "right": {"metric": "us"}},
                            {"as": "margin", "op": "divide", "left": {"metric": "remaining"}, "right": {"metric": "total"}},
                            {"as": "scaled", "op": "multiply", "left": {"metric": "margin"}, "right": {"value": 12}},
                            {"as": "adjusted", "op": "add", "left": {"metric": "scaled"}, "right": {"value": -1}},
                            {"as": "undefined", "op": "divide", "left": {"metric": "total"}, "right": {"value": 0}}]}
                        derived = run(calculated)["rows"][0]
                        self.assertAlmostEqual(float(derived["remaining"]), 5)
                        self.assertAlmostEqual(float(derived["margin"]), 5/12)
                        self.assertAlmostEqual(float(derived["adjusted"]), 4)
                        self.assertIsNone(derived["undefined"])
                        self.assertEqual(run({**calculated, "aggregateFilters": [{"field": "adjusted", "op": "gt", "value": 5}]})["rows"], [])
                        aggregates = run({"metrics": [
                            {"op": "count", "as": "rows"},
                            {"op": "count_distinct", "field": "country", "as": "countries"},
                            {"op": "min", "field": "amount", "as": "low"},
                            {"op": "max", "field": "amount", "as": "high"},
                            {"op": "avg", "field": "amount", "as": "mean"},
                            {"op": "count", "as": "conditional", "where": disjunction}]})["rows"][0]
                        self.assertEqual(aggregates, {"rows": 3, "countries": 2, "low": 2, "high": 7, "mean": 4, "conditional": 1})
                        zero = {"metrics": [{"op": "count", "as": "n"}], "ratios": [{"numerator": "n", "denominator": "n", "as": "r"}], "filters": [{"field": "country", "op": "eq", "value": "missing"}]}
                        self.assertEqual(run(zero)["rows"], [{"n": 0, "r": None}])
                        filtered = {**ratio, "aggregateWhere": {"any": [{"field": "total", "op": "gt", "value": 500}, {"field": "share", "op": "lt", "value": 0.1}]}}
                        self.assertEqual(run(filtered)["rows"], [])
                        grouped = {**total, "dimensions": ["country"], "orderBy": [{"field": "country", "direction": "asc", "nulls": "first"}], "limit": 1}
                        self.assertEqual(run(grouped)["rows"], [{"country": None, "total": 2}])
                        self.assertTrue(run(grouped)["truncated"])
                        self.assertEqual(run({**grouped, "offset": 1})["rows"], [{"country": "CN", "total": 3}])
                        timed = run({**total, "timeDimensions": [{"field": "happened", "grain": "day", "as": "day"}]})
                        self.assertEqual(len(timed["rows"]), 1)
                        self.assertEqual(timed["rows"][0]["total"], 12)
                        joined = {**dataset, "columns": [*dataset["columns"], "title"], "joins": [{"type": "left", "schema": "main", "table": "labels", "on": [{"base": "tenant", "joined": "tenant"}, {"base": "country", "joined": "country"}], "columns": [{"field": "title", "as": "title"}]}]}
                        rows = run({"dimensions": ["title"], "filters": [{"field": "country", "op": "eq", "value": "US"}]}, joined)["rows"]
                        self.assertEqual(rows, [{"title": "Allowed"}])
                        with self.assertRaises(KeyError):
                            run({"dimensions": ["unregistered"]})
                        with self.assertRaises(KeyError):
                            run(total, policies=[{"field": "unregistered", "op": "eq", "value": "alpha"}])
                        self.assertEqual(run({"filters": [{"field": "country", "op": "contains", "value": "%"}]})["rows"], [])
                        self.assertEqual(run({**total, "filters": [{"field": "country", "op": "contains", "value": "U"}]})["rows"], [{"total": 7}])
                        self.assertEqual(run(total, policies=[{"field": "tenant", "op": "contains", "value": "alph"}])["rows"], [{"total": 12}])
                        self.assertEqual(run({"metrics": [{"op": "sum", "field": "amount", "as": "total", "filters": [{"field": "country", "op": "contains", "value": "U"}]}]})["rows"], [{"total": 7}])
                        self.assertEqual(run({**total, "aggregateFilters": [{"field": "total", "op": "contains", "value": "2"}]})["rows"], [{"total": 12}])


if __name__ == "__main__":
    unittest.main()
