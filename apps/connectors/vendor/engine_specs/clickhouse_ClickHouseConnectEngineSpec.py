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

class ClickHouseConnectEngineSpec(BaseEngineSpec):
    selection_depth = 3
    extraction_gaps = []
    engine = 'clickhousedb'
    engine_aliases = []
    drivers = {}
    default_driver = 'connect'
    _time_grain_expressions = {None: '{col}', 'PT1M': 'toStartOfMinute(toDateTime({col}))', 'PT5M': 'toDateTime(intDiv(toUInt32(toDateTime({col})), 300)*300)', 'PT10M': 'toDateTime(intDiv(toUInt32(toDateTime({col})), 600)*600)', 'PT15M': 'toDateTime(intDiv(toUInt32(toDateTime({col})), 900)*900)', 'PT30M': 'toDateTime(intDiv(toUInt32(toDateTime({col})), 1800)*1800)', 'PT1H': 'toStartOfHour(toDateTime({col}))', 'P1D': 'toStartOfDay(toDateTime({col}))', 'P1W': 'toMonday(toDateTime({col}))', 'P1M': 'toStartOfMonth(toDateTime({col}))', 'P3M': 'toStartOfQuarter(toDateTime({col}))', 'P1Y': 'toStartOfYear(toDateTime({col}))'}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def adjust_engine_params(
        cls,
        uri: URL,
        connect_args: dict[str, Any],
        catalog: str | None = None,
        schema: str | None = None,
    ) -> tuple[URL, dict[str, Any]]:
        if schema:
            uri = uri.set(database=parse.quote(schema, safe=""))
        return uri, connect_args

    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "{col}"

