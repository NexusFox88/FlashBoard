"""Private upstream integration; one runtime per isolated worker process.

Not a public SQL API. Callers supply authorized SQLAlchemy Select objects or
trusted compiler segments after server authorization and SQLGlot validation.
A parent process must enforce deadlines; this module only bounds returned rows.
"""
from contextlib import contextmanager
import os
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool
from sqlalchemy.exc import NoSuchModuleError
from connector_errors import DriverUnavailable
from local_specs import get_engine_spec


class ConnectorDatabase:
    """Small connection interface consumed by locally extracted catalog hooks."""

    def __init__(self, url, spec, engine):
        self.url_object = url
        self.db_engine_spec = spec
        self._engine = engine

    @contextmanager
    def get_sqla_engine(self, catalog=None, schema=None):
        if catalog is None and schema is None:
            yield self._engine
            return
        url, args = self.db_engine_spec.adjust_engine_params(
            self.url_object, {}, catalog=catalog, schema=schema
        )
        scoped = create_engine(url, connect_args=args, poolclass=NullPool)
        try:
            yield scoped
        finally:
            scoped.dispose()

    @contextmanager
    def get_raw_connection(self, catalog=None, schema=None):
        with self.get_sqla_engine(catalog=catalog, schema=schema) as engine:
            raw = engine.raw_connection()
            try:
                yield raw
            finally:
                raw.close()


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
def connection(uri, read_only=False):
    """Use locally copied hooks and the independently installed SQLAlchemy driver."""
    url = make_url(uri)
    backend = url.get_backend_name()
    get_engine_spec(backend)  # Distinguish absent local source from a missing driver.
    try:
        driver = url.get_driver_name()
    except (NoSuchModuleError, ImportError):
        raise DriverUnavailable() from None
    spec = get_engine_spec(backend, driver)
    url, connect_args = spec.adjust_engine_params(url, {})
    if read_only:
        from connector_errors import UnsupportedQuery
        if (backend, driver) not in (("postgresql", "psycopg2"), ("sqlite", "pysqlite"), ("duckdb", "duckdb_engine")):
            raise UnsupportedQuery()
        if backend == "duckdb":
            connect_args = {**connect_args, "read_only": True}
    try:
        engine = create_engine(url, connect_args=connect_args, poolclass=NullPool)
    except (NoSuchModuleError, ImportError):
        raise DriverUnavailable() from None
    database = ConnectorDatabase(url, spec, engine)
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


def execute_statement(engine, statement):
    """Execute trusted compiler segments using DBAPI binding, not SQL interpolation.

    Text and bound values remain separate all the way to the driver. PostgreSQL's
    DBAPI percent escaping is applied only to literal SQL segments. Statements
    have compiler-inserted limits; fetchmany also bounds returned rows. The parent
    process enforces timeout, cancellation and response byte limits.
    """
    backend = engine.dialect.name
    segments, values = statement["segments"], tuple(statement["values"])
    sql = ("%s".join(segment.replace("%", "%%") for segment in segments)
           if backend == "postgresql" else "?".join(segments))
    with engine.connect() as opened:
        if backend == "postgresql":
            opened.exec_driver_sql("SET TRANSACTION READ ONLY")
        elif backend == "sqlite":
            opened.exec_driver_sql("PRAGMA query_only=ON")
        result = opened.exec_driver_sql(sql, values)
        try:
            columns = list(result.keys())
            description = result.cursor.description
            rows = result.fetchmany(statement["limit"] + 1)
            output = {
                "columns": columns,
                "rows": [dict(zip(columns, row)) for row in rows[:statement["limit"]]],
                "rowCount": min(len(rows), statement["limit"]),
                "truncated": len(rows) > statement["limit"],
            }
            if statement["describe"]:
                types = [str(field[1]) if field[1] is not None else None for field in description]
                if backend == "postgresql":
                    # Ask the database for type names; do not infer from sampled rows.
                    # DBAPI omits general typmods, so preserve base types only.
                    types = [row[0] for row in opened.exec_driver_sql(
                        "SELECT pg_catalog.format_type(t.oid, NULL) FROM unnest(%(types)s::oid[]) WITH ORDINALITY AS t(oid, n) ORDER BY n",
                        {"types": [field[1] for field in description]},
                    )]
                output["fields"] = [{
                    "name": field[0],
                    "databaseType": types[index],
                    "nullable": None,
                } for index, field in enumerate(description)]
            return output
        finally:
            result.close()
