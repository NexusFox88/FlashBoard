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

class DrillEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'drill'
    engine_aliases = []
    drivers = {}
    default_driver = 'sadrill'
    _time_grain_expressions = {None: '{col}', 'PT1S': "NEARESTDATE({col}, 'SECOND')", 'PT1M': "NEARESTDATE({col}, 'MINUTE')", 'PT15M': "NEARESTDATE({col}, 'QUARTER_HOUR')", 'PT30M': "NEARESTDATE({col}, 'HALF_HOUR')", 'PT1H': "NEARESTDATE({col}, 'HOUR')", 'P1D': "NEARESTDATE({col}, 'DAY')", 'P1W': "NEARESTDATE({col}, 'WEEK_SUNDAY')", 'P1M': "NEARESTDATE({col}, 'MONTH')", 'P3M': "NEARESTDATE({col}, 'QUARTER')", 'P1Y': "NEARESTDATE({col}, 'YEAR')"}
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
            uri = uri.set(database=parse.quote(schema.replace(".", "/"), safe=""))

        return uri, connect_args

    @classmethod
    def epoch_to_dttm(cls) -> str:
        return cls.epoch_ms_to_dttm().replace("{col}", "({col}*1000)")


    @classmethod
    def epoch_ms_to_dttm(cls) -> str:
        return "TO_DATE({col})"

