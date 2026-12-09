"""Local connector selection and installed dialect discovery. No BI application imports."""
from connector_errors import ConnectorNotFound
from functools import lru_cache
from importlib.metadata import entry_points
from sqlalchemy.engine import make_url
from sqlalchemy.dialects import registry
from vendor.engine_specs import SPECS
from vendor.engine_specs.base import BaseEngineSpec


@lru_cache(maxsize=1)
def inventory():
    # Driver names come from SQLAlchemy and installed dialect entry points.
    candidates = {"postgresql", "postgresql.psycopg2", "postgresql.pg8000",
                  "mysql", "mysql.mysqldb", "mysql.pymysql", "mysql.mysqlconnector",
                  "mariadb", "mariadb.pymysql", "sqlite", "sqlite.pysqlite",
                  "mssql", "mssql.pyodbc", "oracle", "oracle.cx_oracle"}
    candidates.update(ep.name for ep in entry_points(group="sqlalchemy.dialects"))
    for spec in SPECS:
        for backend in [spec.engine, *spec.engine_aliases]:
            candidates.add(backend)
            candidates.update(backend + "." + driver for driver in spec.drivers)
    available = {}
    for candidate in sorted(candidates):
        try:
            dialect = registry.load(candidate)
            dialect.dbapi()
            scheme = candidate.replace(".", "+", 1)
            backend = candidate.split(".")[0]
            available.setdefault(backend, {})[scheme] = dialect.driver
        except Exception:
            continue
    entries = []
    for spec in SPECS:
        matches = {}
        for backend in [spec.engine, *spec.engine_aliases]:
            for scheme, driver in available.get(backend, {}).items():
                if get_engine_spec(backend, driver) is spec:
                    matches[scheme] = driver
        entries.append({"engine": spec.engine, "drivers": sorted(set(matches.values())),
                        "schemes": sorted(matches),
                        "routes": [{"scheme": scheme, "driver": driver} for scheme, driver in sorted(matches.items())],
                        "upstreamClass": f"{spec.__module__}.{spec.__name__}",
                        "extractionGaps": spec.extraction_gaps})
    return entries


def get_engine_spec(backend, driver=None):
    exact = [spec for spec in SPECS if spec.engine == backend]
    aliases = [spec for spec in SPECS if backend in spec.engine_aliases]
    matches = sorted(exact or aliases, key=lambda spec: (spec.selection_depth, spec.__name__))
    if driver:
        preferred = [spec for spec in matches if driver == getattr(spec, "default_driver", None)]
        if not preferred:
            preferred = [spec for spec in matches if driver in spec.drivers]
        if preferred:
            return preferred[0]
    if not matches:
        raise ConnectorNotFound()
    return matches[0]
