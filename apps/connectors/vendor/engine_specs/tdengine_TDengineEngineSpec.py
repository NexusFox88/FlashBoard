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

class TDengineEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'taosws'
    engine_aliases = []
    drivers = {}
    default_driver = 'taosws'
    _time_grain_expressions = {None: '{col}', 'PT1S': 'TIMETRUNCATE({col}, 1s, 0)', 'PT1M': 'TIMETRUNCATE({col}, 1m, 0)', 'PT1H': 'TIMETRUNCATE({col}, 1h, 0)', 'P1D': 'TIMETRUNCATE({col}, 1d, 0)', 'P1W': 'TIMETRUNCATE({col}, 1w, 0)'}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True
