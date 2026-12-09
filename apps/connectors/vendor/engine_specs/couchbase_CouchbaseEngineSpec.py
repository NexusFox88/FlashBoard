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

class CouchbaseEngineSpec(BaseEngineSpec):
    selection_depth = 2
    extraction_gaps = []
    engine = 'couchbase'
    engine_aliases = ['couchbasedb']
    drivers = {}
    default_driver = 'couchbase'
    _time_grain_expressions = {None: '{col}', 'PT1S': "DATE_TRUNC_STR(TOSTRING({col}),'second')", 'PT1M': "DATE_TRUNC_STR(TOSTRING({col}),'minute')", 'PT1H': "DATE_TRUNC_STR(TOSTRING({col}),'hour')", 'P1D': "DATE_TRUNC_STR(TOSTRING({col}),'day')", 'P1M': "DATE_TRUNC_STR(TOSTRING({col}),'month')", 'P1Y': "DATE_TRUNC_STR(TOSTRING({col}),'year')", 'P3M': "DATE_TRUNC_STR(TOSTRING({col}),'quarter')"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "MILLIS_TO_STR({col} * 1000)"


    @classmethod
    def epoch_ms_to_dttm(cls) -> str:
        return "MILLIS_TO_STR({col})"

