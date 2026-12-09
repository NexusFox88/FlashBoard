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

class YDBEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'yql'
    engine_aliases = ['ydb', 'yql+ydb']
    drivers = {}
    default_driver = 'ydb'
    _time_grain_expressions = {None: '{col}', 'PT1S': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('PT1S')))", 'PT30S': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('PT30S')))", 'PT1M': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('PT1M')))", 'PT5M': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('PT5M')))", 'PT10M': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('PT10M')))", 'PT15M': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('PT15M')))", 'PT30M': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('PT30M')))", 'PT1H': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('PT1H')))", 'P1D': "DateTime::MakeDatetime(DateTime::StartOf({col}, Interval('P1D')))", 'P1W': 'DateTime::MakeDatetime(DateTime::StartOfWeek({col}))', 'P1M': 'DateTime::MakeDatetime(DateTime::StartOfMonth({col}))', 'P3M': 'DateTime::MakeDatetime(DateTime::StartOfQuarter({col}))', 'P1Y': 'DateTime::MakeDatetime(DateTime::StartOfYear({col}))'}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "DateTime::MakeDatetime({col})"

