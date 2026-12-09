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

class DatabricksPythonConnectorEngineSpec(BaseEngineSpec):
    selection_depth = 3
    extraction_gaps = []
    engine = 'databricks'
    engine_aliases = []
    drivers = {'databricks-sql-python': 'Databricks SQL Python'}
    default_driver = 'databricks-sql-python'
    _time_grain_expressions = {None: '{col}', 'PT1S': "date_trunc('second', {col})", 'PT1M': "date_trunc('minute', {col})", 'PT1H': "date_trunc('hour', {col})", 'P1D': "date_trunc('day', {col})", 'P1W': "date_trunc('week', {col})", 'P1M': "date_trunc('month', {col})", 'P3M': "date_trunc('quarter', {col})", 'P1Y': "date_trunc('year', {col})", 'P1W/1970-01-03T00:00:00Z': "date_trunc('week', {col} + interval '1 day') + interval '5 days'", '1969-12-28T00:00:00Z/P1W': "date_trunc('week', {col} + interval '1 day') - interval '1 day'"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def get_table_names(
        cls,
        database: Database,
        inspector: Inspector,
        schema: str | None,
    ) -> set[str]:
        return super().get_table_names(
            database, inspector, schema
        ) - cls.get_view_names(database, inspector, schema)

    @classmethod
    def adjust_engine_params(
        cls,
        uri: URL,
        connect_args: dict[str, Any],
        catalog: str | None = None,
        schema: str | None = None,
    ) -> tuple[URL, dict[str, Any]]:
        if catalog:
            uri = uri.update_query_dict({"catalog": catalog})

        if schema:
            uri = uri.update_query_dict({"schema": schema})

        return uri, connect_args


    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "from_unixtime({col})"
