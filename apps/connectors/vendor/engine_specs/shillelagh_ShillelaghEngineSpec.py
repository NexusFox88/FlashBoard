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

class ShillelaghEngineSpec(BaseEngineSpec):
    selection_depth = 2
    extraction_gaps = []
    engine = 'shillelagh'
    engine_aliases = []
    drivers = {'apsw': 'SQLite driver'}
    default_driver = 'apsw'
    _time_grain_expressions = {None: '{col}', 'PT1S': "DATETIME(STRFTIME('%Y-%m-%dT%H:%M:%S', {col}))", 'PT5S': "DATETIME({col}, printf('-%d seconds', CAST(strftime('%S', {col}) AS INT) % 5))", 'PT30S': "DATETIME({col}, printf('-%d seconds', CAST(strftime('%S', {col}) AS INT) % 30))", 'PT1M': "DATETIME(STRFTIME('%Y-%m-%dT%H:%M:00', {col}))", 'PT5M': "DATETIME(STRFTIME('%Y-%m-%dT%H:%M:00', {col}), printf('-%d minutes', CAST(strftime('%M', {col}) AS INT) % 5))", 'PT10M': "DATETIME(STRFTIME('%Y-%m-%dT%H:%M:00', {col}), printf('-%d minutes', CAST(strftime('%M', {col}) AS INT) % 10))", 'PT15M': "DATETIME(STRFTIME('%Y-%m-%dT%H:%M:00', {col}), printf('-%d minutes', CAST(strftime('%M', {col}) AS INT) % 15))", 'PT30M': "DATETIME(STRFTIME('%Y-%m-%dT%H:%M:00', {col}), printf('-%d minutes', CAST(strftime('%M', {col}) AS INT) % 30))", 'PT1H': "DATETIME(STRFTIME('%Y-%m-%dT%H:00:00', {col}))", 'PT6H': "DATETIME(STRFTIME('%Y-%m-%dT%H:00:00', {col}), printf('-%d hours', CAST(strftime('%H', {col}) AS INT) % 6))", 'P1D': "DATETIME({col}, 'start of day')", 'P1W': "DATETIME({col}, 'start of day',             -strftime('%w', {col}) || ' days')", 'P1M': "DATETIME({col}, 'start of month')", 'P3M': "DATETIME({col}, 'start of month', printf('-%d month', (strftime('%m', {col}) - 1) % 3))", 'P1Y': "DATETIME({col}, 'start of year')", 'P1W/1970-01-03T00:00:00Z': "DATETIME({col}, 'start of day', 'weekday 6')", 'P1W/1970-01-04T00:00:00Z': "DATETIME({col}, 'start of day', 'weekday 0')", '1969-12-28T00:00:00Z/P1W': "DATETIME({col}, 'start of day',             -strftime('%w', {col}) || ' days')", '1969-12-29T00:00:00Z/P1W': "DATETIME({col}, 'start of day', '-' ||             ((strftime('%w', {col}) + 6) % 7) || ' days')", 'PT0.5H': "DATETIME(STRFTIME('%Y-%m-%dT%H:%M:00', {col}), printf('-%d minutes', CAST(strftime('%M', {col}) AS INT) % 30))", 'P0.25Y': "DATETIME({col}, 'start of month', printf('-%d month', (strftime('%m', {col}) - 1) % 3))"}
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
        """Need to disregard the schema for Sqlite"""
        return set(inspector.get_table_names())


    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "datetime({col}, 'unixepoch')"

