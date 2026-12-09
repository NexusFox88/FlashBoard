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

class OcientEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'ocient'
    engine_aliases = []
    drivers = {}
    default_driver = None
    _time_grain_expressions = {None: '{col}', 'PT1S': "ROUND({col}, 'SECOND')", 'PT1M': "ROUND({col}, 'MINUTE')", 'PT1H': "ROUND({col}, 'HOUR')", 'P1D': "ROUND({col}, 'DAY')", 'P1W': "ROUND({col}, 'WEEK')", 'P1M': "ROUND({col}, 'MONTH')", 'P0.25Y': "ROUND({col}, 'QUARTER')", 'P1Y': "ROUND({col}, 'YEAR')"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def get_table_names(
        cls, database: Database, inspector: Inspector, schema: Optional[str]
    ) -> set[str]:
        return inspector.get_table_names(schema)


    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "DATEADD(S, {col}, '1970-01-01')"


    @classmethod
    def epoch_ms_to_dttm(cls) -> str:
        return "DATEADD(MS, {col}, '1970-01-01')"

