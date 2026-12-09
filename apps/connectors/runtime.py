"""Private upstream integration; one runtime per isolated worker process.

Not a public SQL API. Callers must supply authorized SQLAlchemy Select objects.
A parent process must enforce deadlines; this module only bounds returned rows.
"""
from contextlib import contextmanager
import os
from types import SimpleNamespace
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool
from local_specs import get_engine_spec


@contextmanager
def application():
    """Set independent connector runtime defaults; no web application exists."""
    names = {"TZ": "UTC", "PGTZ": "UTC"}
    previous = {key: os.environ.get(key) for key in names}
    os.environ.update(names)
    try:
        yield
    finally:
        for key, value in previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


@contextmanager
def connection(uri):
    """Use locally copied hooks and the independently installed SQLAlchemy driver."""
    url = make_url(uri)
    spec = get_engine_spec(url.get_backend_name(), url.get_driver_name())
    url, connect_args = spec.adjust_engine_params(url, {})
    engine = create_engine(url, connect_args=connect_args, poolclass=NullPool)
    @contextmanager
    def get_sqla_engine(**kwargs):
        if kwargs:
            raise NotImplementedError("Catalog/schema engine switching requires local review")
        yield engine
    database = SimpleNamespace(url_object=url, db_engine_spec=spec, get_sqla_engine=get_sqla_engine)
    try:
        yield database, engine
    finally:
        engine.dispose()


def catalog(database, engine, schemas):
    """Discover explicitly requested schemas through the upstream engine spec."""
    from sqlalchemy import inspect
    from vendor.engine_specs.base import Table

    inspector = inspect(engine)
    spec = database.db_engine_spec
    tables = []
    for schema in schemas:
        names = spec.get_table_names(database, inspector, schema)
        names |= spec.get_view_names(database, inspector, schema)
        for name in sorted(names):
            columns = spec.get_columns(inspector, Table(name, schema))
            tables.append({
                "schema": schema or inspector.default_schema_name,
                "name": name,
                "columns": [{"name": column["name"], "type": str(column["type"])} for column in columns],
            })
    return {"tables": tables}


def execute_select(engine, statement, parameters, max_rows=1000):
    """Execute a trusted, already-authorized query with bound parameters.

    Select-only shape is not database read-only enforcement (functions can write).
    Deployments must use source-side read-only grants. No deadlines here yet.
    """
    from sqlalchemy.sql.selectable import Select

    if not isinstance(statement, Select):
        raise ValueError("Expected structured SELECT")
    if type(max_rows) is not int or not 1 <= max_rows <= 1000:
        raise ValueError("Invalid result limit")
    with engine.connect() as opened:
        result = opened.execute(statement.limit(max_rows + 1), parameters)
        try:
            rows = result.fetchmany(max_rows + 1)
            return {
                "columns": list(result.keys()),
                "rows": [dict(row._mapping) for row in rows[:max_rows]],
                "truncated": len(rows) > max_rows,
            }
        finally:
            result.close()
