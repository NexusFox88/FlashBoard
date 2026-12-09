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

class MonetDbEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'monetdb'
    engine_aliases = []
    drivers = {}
    default_driver = 'pymonetdb'
    _time_grain_expressions = {None: '{col}', 'PT1S': 'CAST(FLOOR(EXTRACT(EPOCH FROM {col})) AS TIMESTAMP)', 'PT1M': 'CAST({col} AS TIMESTAMP) - CAST(EXTRACT(SECOND FROM {col}) AS INTERVAL SECOND)', 'PT1H': 'CAST({col} AS TIMESTAMP) - CAST(EXTRACT(MINUTE FROM {col}) AS INTERVAL MINUTE) - CAST(EXTRACT(SECOND FROM {col}) AS INTERVAL SECOND)', 'P1D': 'CAST({col} AS DATE)', 'P1M': "CAST(EXTRACT(YEAR FROM {col}) || '-' || LPAD(CAST(EXTRACT(MONTH FROM {col}) AS VARCHAR), 2, '0') || '-01' AS DATE)", 'P1Y': "CAST(EXTRACT(YEAR FROM {col}) || '-01-01' AS DATE)"}
    _date_trunc_functions = {}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True
