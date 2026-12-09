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

class DorisEngineSpec(BaseEngineSpec):
    selection_depth = 3
    extraction_gaps = []
    engine = 'pydoris'
    engine_aliases = ['doris']
    drivers = {}
    default_driver = 'pydoris'
    _time_grain_expressions = {None: '{col}', 'PT1S': 'DATE_ADD(DATE({col}), INTERVAL (HOUR({col})*60*60 + MINUTE({col})*60 + SECOND({col})) SECOND)', 'PT1M': 'DATE_ADD(DATE({col}), INTERVAL (HOUR({col})*60 + MINUTE({col})) MINUTE)', 'PT1H': 'DATE_ADD(DATE({col}), INTERVAL HOUR({col}) HOUR)', 'P1D': 'DATE({col})', 'P1W': 'DATE(DATE_SUB({col}, INTERVAL DAYOFWEEK({col}) - 1 DAY))', 'P1M': 'DATE(DATE_SUB({col}, INTERVAL DAYOFMONTH({col}) - 1 DAY))', 'P3M': 'MAKEDATE(YEAR({col}), 1) + INTERVAL QUARTER({col}) QUARTER - INTERVAL 1 QUARTER', 'P1Y': 'DATE(DATE_SUB({col}, INTERVAL DAYOFYEAR({col}) - 1 DAY))', '1969-12-29T00:00:00Z/P1W': 'DATE(DATE_SUB({col}, INTERVAL DAYOFWEEK(DATE_SUB({col}, INTERVAL 1 DAY)) - 1 DAY))'}
    _date_trunc_functions = {}
    enforce_uri_query_params = {'mysqldb': {'local_infile': 0}, 'mysqlconnector': {'allow_local_infile': 0}}
    try_remove_schema_from_table_name = True

    @classmethod
    def adjust_engine_params(
        cls,
        uri: URL,
        connect_args: dict[str, Any],
        catalog: Optional[str] = None,
        schema: Optional[str] = None,
    ) -> tuple[URL, dict[str, Any]]:
        if not uri.database:
            raise ValueError("Doris requires a database to be specified in the URI.")
        elif "." not in uri.database:
            current_catalog, current_schema = None, uri.database
        else:
            current_catalog, current_schema = uri.database.split(".", 1)

        # and possibly override them
        catalog = catalog or current_catalog
        schema = schema or current_schema

        database = ".".join(part for part in (catalog, schema) if part)
        uri = uri.set(database=database)

        return uri, connect_args


    @classmethod
    def epoch_to_dttm(cls) -> str:
        return "from_unixtime({col})"

