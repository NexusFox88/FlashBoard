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

class DatabendConnectEngineSpec(BaseEngineSpec):
    selection_depth = 3
    extraction_gaps = []
    engine = 'databend'
    engine_aliases = []
    drivers = {}
    default_driver = 'databend'
    _time_grain_expressions = {None: '{col}', 'PT1S': "DATE_TRUNC('SECOND', {col})", 'PT1M': 'to_start_of_minute(TO_DATETIME({col}))', 'PT5M': 'to_start_of_five_minutes(TO_DATETIME({col}))', 'PT10M': 'to_start_of_ten_minutes(TO_DATETIME({col}))', 'PT15M': 'to_start_of_fifteen_minutes(TO_DATETIME({col}))', 'PT1H': 'to_start_of_hour(TO_DATETIME({col}))', 'P1D': 'to_start_of_day(TO_DATETIME({col}))', 'P1W': 'to_monday(TO_DATETIME({col}))', 'P1M': 'to_start_of_month(TO_DATETIME({col}))', 'P3M': 'to_start_of_quarter(TO_DATETIME({col}))', 'P1Y': 'to_start_of_year(TO_DATETIME({col}))'}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "{col}"

