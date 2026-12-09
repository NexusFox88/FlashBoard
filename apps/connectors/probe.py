"""Real upstream integration probe; no product support claim."""
import json
import os
import tempfile
from sqlalchemy import bindparam, column, create_engine, func, select, table, text
from runtime import application, catalog, connection, execute_select


def main():
    results = []
    with tempfile.TemporaryDirectory(prefix="flashboard-connector-fixtures-") as home:
        with application():
            for backend in ("sqlite", "duckdb"):
                uri = f"{backend}:///{home}/{backend}.db"
                fixture = create_engine(uri)
                try:
                    with fixture.begin() as opened:
                        opened.execute(text("CREATE TABLE sales (tenant VARCHAR, amount INTEGER)"))
                        opened.execute(text("INSERT INTO sales VALUES (:tenant, :amount)"), [
                            {"tenant": "alpha", "amount": 7},
                            {"tenant": "beta", "amount": 999},
                        ])
                finally:
                    fixture.dispose()
                with connection(uri) as (database, engine):
                    discovered = catalog(database, engine, [None])
                    sales = next(item for item in discovered["tables"] if item["name"] == "sales")
                    assert {item["name"] for item in sales["columns"]} == {"tenant", "amount"}
                    source = table("sales", column("tenant"), column("amount"))
                    query = select(func.sum(source.c.amount).label("amount")).where(source.c.tenant == bindparam("tenant"))
                    result = execute_select(engine, query, {"tenant": "alpha"})
                    assert result["rows"] == [{"amount": 7}]
                    injection = execute_select(engine, query, {"tenant": "alpha' OR 1=1 --"})
                    assert injection["rows"] == [{"amount": None}]
                    limited = execute_select(engine, select(source.c.amount).order_by(source.c.amount), {}, 1)
                    assert limited["rows"] == [{"amount": 7}] and limited["truncated"]
                    try:
                        execute_select(engine, text("DELETE FROM sales"), {})
                        raise AssertionError("Text statement accepted")
                    except ValueError:
                        pass
                    spec = database.db_engine_spec
                    results.append({"backend": backend, "upstreamClass": f"{spec.__module__}.{spec.__name__}", "catalogVerified": True, "bindingAndLimitVerified": True})
            if uri := os.environ.get("TEST_DATABASE_URL"):
                # Existing dedicated tests/fixture.sql database; never initialize here.
                with connection(uri) as (database, engine):
                    discovered = catalog(database, engine, ["public"])
                    assert any(item["name"] == "sales" for item in discovered["tables"])
                    source = table("sales", column("tenant_id"), column("revenue"), schema="public")
                    query = select(func.sum(source.c.revenue).label("amount")).where(source.c.tenant_id == bindparam("tenant"))
                    assert execute_select(engine, query, {"tenant": "alpha"})["rows"][0]["amount"] == 5400
                    assert execute_select(engine, query, {"tenant": "alpha' OR 1=1 --"})["rows"][0]["amount"] is None
                    spec = database.db_engine_spec
                    results.append({"backend": "postgresql", "upstreamClass": f"{spec.__module__}.{spec.__name__}", "catalogVerified": True, "boundFixtureAggregateVerified": True})
    print(json.dumps({"probeOnly": True, "results": results}))


if __name__ == "__main__":
    main()
