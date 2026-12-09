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

class SybaseEngineSpec(BaseEngineSpec):
    selection_depth = 2
    extraction_gaps = []
    engine = 'sybase'
    engine_aliases = ['sybase_sqlany']
    drivers = {}
    default_driver = 'pyodbc'
    _time_grain_expressions = {None: '{col}', 'PT1S': "DATEADD(SECOND,             DATEDIFF(SECOND, '2000-01-01', {col}), '2000-01-01')", 'PT1M': 'DATEADD(MINUTE, DATEDIFF(MINUTE, 0, {col}), 0)', 'PT5M': 'DATEADD(MINUTE,             DATEDIFF(MINUTE, 0, {col}) / 5 * 5, 0)', 'PT10M': 'DATEADD(MINUTE,             DATEDIFF(MINUTE, 0, {col}) / 10 * 10, 0)', 'PT15M': 'DATEADD(MINUTE,             DATEDIFF(MINUTE, 0, {col}) / 15 * 15, 0)', 'PT30M': 'DATEADD(MINUTE,             DATEDIFF(MINUTE, 0, {col}) / 30 * 30, 0)', 'PT1H': 'DATEADD(HOUR, DATEDIFF(HOUR, 0, {col}), 0)', 'P1D': 'DATEADD(DAY, DATEDIFF(DAY, 0, {col}), 0)', 'P1W': 'DATEADD(DAY, 1 - DATEPART(WEEKDAY, {col}), DATEADD(DAY, DATEDIFF(DAY, 0, {col}), 0))', 'P1M': 'DATEADD(MONTH, DATEDIFF(MONTH, 0, {col}), 0)', 'P3M': 'DATEADD(QUARTER, DATEDIFF(QUARTER, 0, {col}), 0)', 'P1Y': 'DATEADD(YEAR, DATEDIFF(YEAR, 0, {col}), 0)', '1969-12-28T00:00:00Z/P1W': 'DATEADD(DAY, -1, DATEADD(WEEK, DATEDIFF(WEEK, 0, {col}), 0))', '1969-12-29T00:00:00Z/P1W': 'DATEADD(WEEK, DATEDIFF(WEEK, 0, DATEADD(DAY, -1, {col})), 0)'}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "dateadd(S, {col}, '1970-01-01')"

