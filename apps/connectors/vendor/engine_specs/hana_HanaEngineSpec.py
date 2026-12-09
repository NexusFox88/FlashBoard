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

class HanaEngineSpec(BaseEngineSpec):
    selection_depth = 2
    extraction_gaps = []
    engine = 'hana'
    engine_aliases = []
    drivers = {}
    default_driver = None
    _time_grain_expressions = {None: '{col}', 'PT1S': 'TO_TIMESTAMP(SUBSTRING(TO_TIMESTAMP({col}),0,20))', 'PT1M': "TO_TIMESTAMP(SUBSTRING(TO_TIMESTAMP({col}),0,17) || '00')", 'PT1H': "TO_TIMESTAMP(SUBSTRING(TO_TIMESTAMP({col}),0,14) || '00:00')", 'P1D': 'TO_DATE({col})', 'P1M': "TO_DATE(SUBSTRING(TO_DATE({col}),0,7)||'-01')", 'P3M': "TO_DATE(SUBSTRING(                    TO_DATE({col}), 0, 5)|| LPAD(CAST((CAST(SUBSTRING(QUARTER(                    TO_DATE({col}), 1), 7, 1) as int)-1)*3 +1 as text),2,'0') ||'-01')", 'P1Y': "TO_DATE(YEAR({col})||'-01-01')"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "(timestamp 'epoch' + {col} * interval '1 second')"

