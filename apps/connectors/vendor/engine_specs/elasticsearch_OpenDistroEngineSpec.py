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

class OpenDistroEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'odelasticsearch'
    engine_aliases = []
    drivers = {}
    default_driver = None
    _time_grain_expressions = {None: '{col}', 'PT1S': "date_format({col}, 'yyyy-MM-dd HH:mm:ss.000')", 'PT1M': "date_format({col}, 'yyyy-MM-dd HH:mm:00.000')", 'PT1H': "date_format({col}, 'yyyy-MM-dd HH:00:00.000')", 'P1D': "date_format({col}, 'yyyy-MM-dd 00:00:00.000')", 'P1M': "date_format({col}, 'yyyy-MM-01 00:00:00.000')", 'P1Y': "date_format({col}, 'yyyy-01-01 00:00:00.000')"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True
