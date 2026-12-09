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

class KustoSqlEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'kustosql'
    engine_aliases = []
    drivers = {}
    default_driver = None
    _time_grain_expressions = {None: '{col}', 'PT1S': "DATEADD(second,             'DATEDIFF(second, 2000-01-01', {col}), '2000-01-01')", 'PT1M': 'DATEADD(minute, DATEDIFF(minute, 0, {col}), 0)', 'PT5M': 'DATEADD(minute, DATEDIFF(minute, 0, {col}) / 5 * 5, 0)', 'PT10M': 'DATEADD(minute,             DATEDIFF(minute, 0, {col}) / 10 * 10, 0)', 'PT15M': 'DATEADD(minute,             DATEDIFF(minute, 0, {col}) / 15 * 15, 0)', 'PT0.5H': 'DATEADD(minute, DATEDIFF(minute, 0, {col}) / 30 * 30, 0)', 'PT1H': 'DATEADD(hour, DATEDIFF(hour, 0, {col}), 0)', 'P1D': 'DATEADD(day, DATEDIFF(day, 0, {col}), 0)', 'P1W': 'DATEADD(day, -1, DATEADD(week, DATEDIFF(week, 0, {col}), 0))', 'P1M': 'DATEADD(month, DATEDIFF(month, 0, {col}), 0)', 'P3M': 'DATEADD(quarter, DATEDIFF(quarter, 0, {col}), 0)', 'P1Y': 'DATEADD(year, DATEDIFF(year, 0, {col}), 0)', '1969-12-28T00:00:00Z/P1W': 'DATEADD(day, -1, DATEADD(week, DATEDIFF(week, 0, {col}), 0))', '1969-12-29T00:00:00Z/P1W': 'DATEADD(week, DATEDIFF(week, 0, DATEADD(day, -1, {col})), 0)'}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True
