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

class DatastoreEngineSpec(BaseEngineSpec):
    selection_depth = 1
    extraction_gaps = []
    engine = 'datastore'
    engine_aliases = []
    drivers = {}
    default_driver = 'datastore'
    _time_grain_expressions = {None: '{col}', 'PT1S': 'CAST(TIMESTAMP_SECONDS(UNIX_SECONDS(CAST({col} AS TIMESTAMP))) AS {type})', 'PT1M': 'CAST(TIMESTAMP_SECONDS(60 * DIV(UNIX_SECONDS(CAST({col} AS TIMESTAMP)), 60)) AS {type})', 'PT5M': 'CAST(TIMESTAMP_SECONDS(5*60 * DIV(UNIX_SECONDS(CAST({col} AS TIMESTAMP)), 5*60)) AS {type})', 'PT10M': 'CAST(TIMESTAMP_SECONDS(10*60 * DIV(UNIX_SECONDS(CAST({col} AS TIMESTAMP)), 10*60)) AS {type})', 'PT15M': 'CAST(TIMESTAMP_SECONDS(15*60 * DIV(UNIX_SECONDS(CAST({col} AS TIMESTAMP)), 15*60)) AS {type})', 'PT30M': 'CAST(TIMESTAMP_SECONDS(30*60 * DIV(UNIX_SECONDS(CAST({col} AS TIMESTAMP)), 30*60)) AS {type})', 'PT1H': '{func}({col}, HOUR)', 'P1D': '{func}({col}, DAY)', 'P1W': '{func}({col}, WEEK)', '1969-12-29T00:00:00Z/P1W': '{func}({col}, ISOWEEK)', 'P1M': '{func}({col}, MONTH)', 'P3M': '{func}({col}, QUARTER)', 'P1Y': '{func}({col}, YEAR)'}
    _date_trunc_functions = {'DATE': 'DATE_TRUNC', 'DATETIME': 'DATETIME_TRUNC', 'TIME': 'TIME_TRUNC', 'TIMESTAMP': 'TIMESTAMP_TRUNC'}
    enforce_uri_query_params = {}
    try_remove_schema_from_table_name = True

    @classmethod
    def get_view_names(  # pylint: disable=unused-argument
        cls,
        database: Database,
        inspector: Inspector,
        schema: str | None,
    ) -> set[str]:
        """
        Get all the view names within the specified schema.

        Per the SQLAlchemy definition if the schema is omitted the database’s default
        schema is used, however some dialects infer the request as schema agnostic.

        The Datastore doesn't have a view. Return an empty set.

        :param database: The database to inspect
        :param inspector: The SQLAlchemy inspector
        :param schema: The schema to inspect
        :returns: The view names
        """
        return set()


    @classmethod
    def adjust_engine_params(
        cls,
        uri: URL,
        connect_args: dict[str, Any],
        catalog: str | None = None,
        schema: str | None = None,
    ) -> tuple[URL, dict[str, Any]]:
        if catalog:
            uri = uri.set(host=catalog, database="")

        return uri, connect_args

