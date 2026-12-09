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

class SnowflakeEngineSpec(BaseEngineSpec):
    selection_depth = 2
    extraction_gaps = []
    engine = 'snowflake'
    engine_aliases = []
    drivers = {}
    default_driver = 'snowflake'
    _time_grain_expressions = {None: '{col}', 'PT1S': "DATE_TRUNC('SECOND', {col})", 'PT1M': "DATE_TRUNC('MINUTE', {col})", 'PT5M': "DATEADD(MINUTE,             FLOOR(DATE_PART(MINUTE, {col}) / 5) * 5, DATE_TRUNC('HOUR', {col}))", 'PT10M': "DATEADD(MINUTE,              FLOOR(DATE_PART(MINUTE, {col}) / 10) * 10, DATE_TRUNC('HOUR', {col}))", 'PT15M': "DATEADD(MINUTE,             FLOOR(DATE_PART(MINUTE, {col}) / 15) * 15, DATE_TRUNC('HOUR', {col}))", 'PT30M': "DATEADD(MINUTE,             FLOOR(DATE_PART(MINUTE, {col}) / 30) * 30, DATE_TRUNC('HOUR', {col}))", 'PT1H': "DATE_TRUNC('HOUR', {col})", 'P1D': "DATE_TRUNC('DAY', {col})", 'P1W': "DATE_TRUNC('WEEK', {col})", 'P1M': "DATE_TRUNC('MONTH', {col})", 'P3M': "DATE_TRUNC('QUARTER', {col})", 'P1Y': "DATE_TRUNC('YEAR', {col})"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def adjust_engine_params(
        cls,
        uri: URL,
        connect_args: dict[str, Any],
        catalog: Optional[str] = None,
        schema: Optional[str] = None,
    ) -> tuple[URL, dict[str, Any]]:
        if "/" in uri.database:
            current_catalog, current_schema = uri.database.split("/", 1)
        else:
            current_catalog, current_schema = uri.database, None

        adjusted_database = "/".join(
            [
                catalog or current_catalog,
                schema or current_schema or "",
            ]
        ).rstrip("/")

        uri = uri.set(database=adjusted_database)

        return uri, connect_args


    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "DATEADD(S, {col}, '1970-01-01')"


    @classmethod
    def epoch_ms_to_dttm(cls) -> str:
        return "DATEADD(MS, {col}, '1970-01-01')"

