# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.
# Modified for Flashboard: application hooks removed; local connector-only dependencies.
from __future__ import annotations
from .base import *
from sqlalchemy.exc import NoSuchTableError

class TrinoEngineSpec(BaseEngineSpec):
    selection_depth = 2
    extraction_gaps = []
    engine = 'trino'
    engine_aliases = []
    drivers = {}
    default_driver = None
    _time_grain_expressions = {None: '{col}', 'PT1S': "date_trunc('second', CAST({col} AS TIMESTAMP))", 'PT5S': "date_trunc('second', CAST({col} AS TIMESTAMP)) - interval '1' second * (second(CAST({col} AS TIMESTAMP)) % 5)", 'PT30S': "date_trunc('second', CAST({col} AS TIMESTAMP)) - interval '1' second * (second(CAST({col} AS TIMESTAMP)) % 30)", 'PT1M': "date_trunc('minute', CAST({col} AS TIMESTAMP))", 'PT5M': "date_trunc('minute', CAST({col} AS TIMESTAMP)) - interval '1' minute * (minute(CAST({col} AS TIMESTAMP)) % 5)", 'PT10M': "date_trunc('minute', CAST({col} AS TIMESTAMP)) - interval '1' minute * (minute(CAST({col} AS TIMESTAMP)) % 10)", 'PT15M': "date_trunc('minute', CAST({col} AS TIMESTAMP)) - interval '1' minute * (minute(CAST({col} AS TIMESTAMP)) % 15)", 'PT0.5H': "date_trunc('minute', CAST({col} AS TIMESTAMP)) - interval '1' minute * (minute(CAST({col} AS TIMESTAMP)) % 30)", 'PT1H': "date_trunc('hour', CAST({col} AS TIMESTAMP))", 'PT6H': "date_trunc('hour', CAST({col} AS TIMESTAMP)) - interval '1' hour * (hour(CAST({col} AS TIMESTAMP)) % 6)", 'P1D': "date_trunc('day', CAST({col} AS TIMESTAMP))", 'P1W': "date_trunc('week', CAST({col} AS TIMESTAMP))", 'P1M': "date_trunc('month', CAST({col} AS TIMESTAMP))", 'P3M': "date_trunc('quarter', CAST({col} AS TIMESTAMP))", 'P1Y': "date_trunc('year', CAST({col} AS TIMESTAMP))", '1969-12-28T00:00:00Z/P1W': "date_trunc('week', CAST({col} AS TIMESTAMP) + interval '1' day) - interval '1' day", '1969-12-29T00:00:00Z/P1W': "date_trunc('week', CAST({col} AS TIMESTAMP))", 'P1W/1970-01-03T00:00:00Z': "date_trunc('week', CAST({col} AS TIMESTAMP) + interval '1' day) + interval '5' day", 'P1W/1970-01-04T00:00:00Z': "date_trunc('week', CAST({col} AS TIMESTAMP)) + interval '6' day"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def _fallback_columns(cls, inspector, table):
        # Adapted from the copied Presto _show_columns helper. Keep driver type
        # parsing and close the connection/result explicitly rather than relying
        # on SQLAlchemy's connectionless execute cleanup.
        from trino.sqlalchemy.datatype import parse_sqltype
        quote = inspector.engine.dialect.identifier_preparer.quote_identifier
        name = ".".join(quote(part) for part in (table.catalog, table.schema, table.table) if part is not None)
        with inspector.bind.connect() as connection:
            result = connection.execute(text("SHOW COLUMNS FROM " + name))
            try:
                return [{"name": row[0], "type": parse_sqltype(row[1])} for row in result.fetchall()]
            finally:
                result.close()

    @classmethod
    def _expand_columns(cls, col: ResultSetColumnType) -> list[ResultSetColumnType]:
        """
        Expand the given column out to one or more columns by analysing their types,
        descending into ROWS and expanding out their inner fields recursively.

        We can only navigate named fields in ROWs in this way, so we can't expand out
        MAP or ARRAY types, nor fields in ROWs which have no name (in fact the trino
        library doesn't correctly parse unnamed fields in ROWs). We won't be able to
        expand ROWs which are nested underneath any of those types, either.

        Expanded columns are named foo.bar.baz and we provide a query_as property to
        instruct the base engine spec how to correctly query them: instead of quoting
        the whole string they have to be quoted like "foo"."bar"."baz" and we then
        alias them to the full dotted string for ease of reference.
        """
        # pylint: disable=import-outside-toplevel
        from trino.sqlalchemy import datatype

        cols = [col]
        col_type = col.get("type")

        if not isinstance(col_type, datatype.ROW):
            return cols

        for inner_name, inner_type in col_type.attr_types:
            outer_name = col["name"]
            name = ".".join([outer_name, inner_name])
            # Preserve field boundaries: a literal dot inside a field is not nesting.
            pieces = [*col.get("_field_path", [outer_name]), inner_name]
            query_name = ".".join('"' + piece.replace('"', '""') + '"' for piece in pieces)

            inner_col = dict(
                name=name,
                column_name=name,
                type=inner_type,
                query_as=query_name + ' AS "' + name.replace('"', '""') + '"',
                _field_path=pieces,
            )
            cols.extend(cls._expand_columns(inner_col))

        return cols


    @classmethod
    def get_columns(
        cls,
        inspector: Inspector,
        table: Table,
        options: dict[str, Any] | None = None,
    ) -> list[ResultSetColumnType]:
        """
        If the "expand_rows" feature is enabled on the database via
        "schema_options", expand the schema definition out to show all
        subfields of nested ROWs as their appropriate dotted paths.
        """
        # The Trino dialect raises `NoSuchTableError` on the inspection methods when the
        # table is empty. We can work around this by running a `SHOW COLUMNS FROM` query
        # when that happens, using the method from the Presto base engine spec.
        try:
            # `SELECT * FROM information_schema.columns WHERE ...`
            sqla_columns = inspector.get_columns(table.table, table.schema)
            base_cols = [dict(column) for column in sqla_columns]
        except NoSuchTableError:
            # `SHOW COLUMNS FROM ...`
            base_cols = cls._fallback_columns(inspector, table)

        if not (options or {}).get("expand_rows"):
            return base_cols

        return [col for base_col in base_cols for col in cls._expand_columns(base_col)]


    @classmethod
    def adjust_engine_params(
        cls,
        uri: URL,
        connect_args: dict[str, Any],
        catalog: str | None = None,
        schema: str | None = None,
    ) -> tuple[URL, dict[str, Any]]:
        if uri.database and "/" in uri.database:
            current_catalog, current_schema = uri.database.split("/", 1)
        else:
            current_catalog, current_schema = uri.database, None

        if schema:
            schema = parse.quote(schema, safe="")

        adjusted_database = "/".join(
            [
                catalog or current_catalog or "",
                schema or current_schema or "",
            ]
        ).rstrip("/")

        uri = uri.set(database=adjusted_database)

        return uri, connect_args

    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "from_unixtime({col})"

