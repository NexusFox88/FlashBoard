"""Private upstream integration; one runtime per isolated worker process.

Not a public SQL API. Callers must supply authorized SQLAlchemy Select objects.
A parent process must enforce deadlines; this module only bounds returned rows.
"""
from contextlib import contextmanager, redirect_stdout
from pathlib import Path
import os
import secrets
import sys
import tempfile


@contextmanager
def application():
    """Initialize unchanged upstream code without starting a web listener."""
    with tempfile.TemporaryDirectory(prefix="flashboard-connectors-") as home:
        config = Path(home) / "runtime_config.py"
        config.write_text(
            "SECRET_KEY = " + repr(secrets.token_hex(32)) + "\n"
            "SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'\n"
            "CACHE_CONFIG = {'CACHE_TYPE': 'NullCache'}\n"
            "DATA_CACHE_CONFIG = {'CACHE_TYPE': 'NullCache'}\n"
            "FILTER_STATE_CACHE_CONFIG = {'CACHE_TYPE': 'NullCache'}\n"
            "EXPLORE_FORM_DATA_CACHE_CONFIG = {'CACHE_TYPE': 'NullCache'}\n"
            "WTF_CSRF_ENABLED = False\n"
        )
        names = {"SUPERSET_HOME": home, "SUPERSET_CONFIG_PATH": str(config),
                 "TZ": "UTC", "PGTZ": "UTC"}
        previous = {key: os.environ.get(key) for key in names}
        os.environ.update(names)
        try:
            # Upstream prints configuration paths; reserve stdout for our protocol.
            with redirect_stdout(sys.stderr):
                from superset.app import create_app
                app = create_app("superset.config")
            with app.app_context():
                yield
        finally:
            for key, value in previous.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value


@contextmanager
def connection(uri):
    """Delegate URI validation and engine adjustment to upstream Database."""
    from superset.models.core import Database

    database = Database(database_name="flashboard-runtime", sqlalchemy_uri=uri)
    with database.get_sqla_engine() as engine:
        try:
            yield database, engine
        finally:
            engine.dispose()


def catalog(database, engine, schemas):
    """Discover explicitly requested schemas through the upstream engine spec."""
    from sqlalchemy import inspect
    from superset.sql.parse import Table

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
