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

class MotherDuckEngineSpec(BaseEngineSpec):
    selection_depth = 3
    extraction_gaps = []
    engine = 'motherduck'
    engine_aliases = ['duckdb']
    drivers = {}
    default_driver = 'duckdb_engine'
    _time_grain_expressions = {None: '{col}', 'PT1S': "DATE_TRUNC('second', {col})", 'PT1M': "DATE_TRUNC('minute', {col})", 'PT1H': "DATE_TRUNC('hour', {col})", 'P1D': "DATE_TRUNC('day', {col})", 'P1W': "DATE_TRUNC('week', {col})", 'P1M': "DATE_TRUNC('month', {col})", 'P3M': "DATE_TRUNC('quarter', {col})", 'P1Y': "DATE_TRUNC('year', {col})"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def get_table_names(
        cls, database: Database, inspector: Inspector, schema: str | None
    ) -> set[str]:
        return set(inspector.get_table_names(schema))


    @classmethod
    def adjust_engine_params(
        cls,
        uri: URL,
        connect_args: dict[str, Any],
        catalog: str | None = None,
        schema: str | None = None,
    ) -> tuple[URL, dict[str, Any]]:
        if catalog:
            uri = uri.set(database=f"md:{catalog}")

        return uri, connect_args


    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "datetime({col}, 'unixepoch')"

