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

class DruidEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'druid'
    engine_aliases = []
    drivers = {}
    default_driver = None
    _time_grain_expressions = {None: '{col}', 'PT1S': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT1S')", 'PT5S': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT5S')", 'PT30S': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT30S')", 'PT1M': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT1M')", 'PT5M': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT5M')", 'PT10M': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT10M')", 'PT15M': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT15M')", 'PT30M': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT30M')", 'PT1H': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT1H')", 'PT6H': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'PT6H')", 'P1D': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'P1D')", 'P1W': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'P1W')", 'P1M': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'P1M')", 'P3M': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'P3M')", 'P1Y': "TIME_FLOOR(CAST({col} AS TIMESTAMP), 'P1Y')", 'P1W/1970-01-03T00:00:00Z': "TIME_SHIFT(TIME_FLOOR(TIME_SHIFT(CAST({col} AS TIMESTAMP), 'P1D', 1), 'P1W'), 'P1D', 5)", '1969-12-28T00:00:00Z/P1W': "TIME_SHIFT(TIME_FLOOR(TIME_SHIFT(CAST({col} AS TIMESTAMP), 'P1D', 1), 'P1W'), 'P1D', -1)"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def epoch_to_dttm(cls) -> str:
        """
        Convert from number of seconds since the epoch to a timestamp.
        """
        return "MILLIS_TO_TIMESTAMP({col} * 1000)"


    @classmethod
    def epoch_ms_to_dttm(cls) -> str:
        """
        Convert from number of milliseconds since the epoch to a timestamp.
        """
        return "MILLIS_TO_TIMESTAMP({col})"

