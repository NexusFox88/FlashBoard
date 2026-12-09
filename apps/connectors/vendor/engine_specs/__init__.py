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

from .arc_ArcEngineSpec import ArcEngineSpec
from .ascend_AscendEngineSpec import AscendEngineSpec
from .athena_AthenaEngineSpec import AthenaEngineSpec
from .aurora_AuroraMySQLDataAPI import AuroraMySQLDataAPI
from .aurora_AuroraMySQLEngineSpec import AuroraMySQLEngineSpec
from .aurora_AuroraPostgresDataAPI import AuroraPostgresDataAPI
from .aurora_AuroraPostgresEngineSpec import AuroraPostgresEngineSpec
from .bigquery_BigQueryEngineSpec import BigQueryEngineSpec
from .clickhouse_ClickHouseBaseEngineSpec import ClickHouseBaseEngineSpec
from .clickhouse_ClickHouseConnectEngineSpec import ClickHouseConnectEngineSpec
from .clickhouse_ClickHouseEngineSpec import ClickHouseEngineSpec
from .cockroachdb_CockroachDbEngineSpec import CockroachDbEngineSpec
from .couchbase_CouchbaseEngineSpec import CouchbaseEngineSpec
from .crate_CrateEngineSpec import CrateEngineSpec
from .d1_CloudflareD1EngineSpec import CloudflareD1EngineSpec
from .databend_DatabendBaseEngineSpec import DatabendBaseEngineSpec
from .databend_DatabendConnectEngineSpec import DatabendConnectEngineSpec
from .databend_DatabendEngineSpec import DatabendEngineSpec
from .databricks_DatabricksBaseEngineSpec import DatabricksBaseEngineSpec
from .databricks_DatabricksDynamicBaseEngineSpec import DatabricksDynamicBaseEngineSpec
from .databricks_DatabricksHiveEngineSpec import DatabricksHiveEngineSpec
from .databricks_DatabricksNativeEngineSpec import DatabricksNativeEngineSpec
from .databricks_DatabricksODBCEngineSpec import DatabricksODBCEngineSpec
from .databricks_DatabricksPythonConnectorEngineSpec import DatabricksPythonConnectorEngineSpec
from .datastore_DatastoreEngineSpec import DatastoreEngineSpec
from .db2_Db2EngineSpec import Db2EngineSpec
from .denodo_DenodoEngineSpec import DenodoEngineSpec
from .doris_DorisEngineSpec import DorisEngineSpec
from .dremio_DremioEngineSpec import DremioEngineSpec
from .drill_DrillEngineSpec import DrillEngineSpec
from .druid_DruidEngineSpec import DruidEngineSpec
from .duckdb_DuckDBEngineSpec import DuckDBEngineSpec
from .duckdb_MotherDuckEngineSpec import MotherDuckEngineSpec
from .dynamodb_DynamoDBEngineSpec import DynamoDBEngineSpec
from .elasticsearch_ElasticSearchEngineSpec import ElasticSearchEngineSpec
from .elasticsearch_OpenDistroEngineSpec import OpenDistroEngineSpec
from .exasol_ExasolEngineSpec import ExasolEngineSpec
from .firebird_FirebirdEngineSpec import FirebirdEngineSpec
from .firebolt_FireboltEngineSpec import FireboltEngineSpec
from .greenplum_GreenplumEngineSpec import GreenplumEngineSpec
from .gsheets_GSheetsEngineSpec import GSheetsEngineSpec
from .hana_HanaEngineSpec import HanaEngineSpec
from .hive_HiveEngineSpec import HiveEngineSpec
from .hologres_HologresEngineSpec import HologresEngineSpec
from .ibmi_IBMiEngineSpec import IBMiEngineSpec
from .impala_ImpalaEngineSpec import ImpalaEngineSpec
from .iotdb_IoTDBEngineSpec import IoTDBEngineSpec
from .kusto_KustoKqlEngineSpec import KustoKqlEngineSpec
from .kusto_KustoSqlEngineSpec import KustoSqlEngineSpec
from .kylin_KylinEngineSpec import KylinEngineSpec
from .mariadb_MariaDBEngineSpec import MariaDBEngineSpec
from .monetdb_MonetDbEngineSpec import MonetDbEngineSpec
from .mongodb_MongoDBEngineSpec import MongoDBEngineSpec
from .mssql_AzureSynapseSpec import AzureSynapseSpec
from .mssql_MssqlEngineSpec import MssqlEngineSpec
from .mysql_MySQLEngineSpec import MySQLEngineSpec
from .netezza_NetezzaEngineSpec import NetezzaEngineSpec
from .oceanbase_OceanBaseEngineSpec import OceanBaseEngineSpec
from .ocient_OcientEngineSpec import OcientEngineSpec
from .oracle_OracleEngineSpec import OracleEngineSpec
from .parseable_ParseableEngineSpec import ParseableEngineSpec
from .phoenix_PhoenixEngineSpec import PhoenixEngineSpec
from .pinot_PinotEngineSpec import PinotEngineSpec
from .postgres_PostgresEngineSpec import PostgresEngineSpec
from .presto_PrestoBaseEngineSpec import PrestoBaseEngineSpec
from .presto_PrestoEngineSpec import PrestoEngineSpec
from .redshift_RedshiftEngineSpec import RedshiftEngineSpec
from .risingwave_RisingWaveDbEngineSpec import RisingWaveDbEngineSpec
from .shillelagh_ShillelaghEngineSpec import ShillelaghEngineSpec
from .singlestore_SingleStoreSpec import SingleStoreSpec
from .snowflake_SnowflakeEngineSpec import SnowflakeEngineSpec
from .solr_SolrEngineSpec import SolrEngineSpec
from .spark_SparkEngineSpec import SparkEngineSpec
from .sqlite_SqliteEngineSpec import SqliteEngineSpec
from .starrocks_StarRocksEngineSpec import StarRocksEngineSpec
from .superset_SupersetEngineSpec import SupersetEngineSpec
from .sybase_SybaseEngineSpec import SybaseEngineSpec
from .tdengine_TDengineEngineSpec import TDengineEngineSpec
from .teradata_TeradataEngineSpec import TeradataEngineSpec
from .timescaledb_TimescaleDBEngineSpec import TimescaleDBEngineSpec
from .trino_TrinoEngineSpec import TrinoEngineSpec
from .vertica_VerticaEngineSpec import VerticaEngineSpec
from .ydb_YDBEngineSpec import YDBEngineSpec
from .yugabytedb_YugabyteDBEngineSpec import YugabyteDBEngineSpec

SPECS = [ArcEngineSpec, AscendEngineSpec, AthenaEngineSpec, AuroraMySQLDataAPI, AuroraMySQLEngineSpec, AuroraPostgresDataAPI, AuroraPostgresEngineSpec, BigQueryEngineSpec, ClickHouseBaseEngineSpec, ClickHouseConnectEngineSpec, ClickHouseEngineSpec, CockroachDbEngineSpec, CouchbaseEngineSpec, CrateEngineSpec, CloudflareD1EngineSpec, DatabendBaseEngineSpec, DatabendConnectEngineSpec, DatabendEngineSpec, DatabricksBaseEngineSpec, DatabricksDynamicBaseEngineSpec, DatabricksHiveEngineSpec, DatabricksNativeEngineSpec, DatabricksODBCEngineSpec, DatabricksPythonConnectorEngineSpec, DatastoreEngineSpec, Db2EngineSpec, DenodoEngineSpec, DorisEngineSpec, DremioEngineSpec, DrillEngineSpec, DruidEngineSpec, DuckDBEngineSpec, MotherDuckEngineSpec, DynamoDBEngineSpec, ElasticSearchEngineSpec, OpenDistroEngineSpec, ExasolEngineSpec, FirebirdEngineSpec, FireboltEngineSpec, GreenplumEngineSpec, GSheetsEngineSpec, HanaEngineSpec, HiveEngineSpec, HologresEngineSpec, IBMiEngineSpec, ImpalaEngineSpec, IoTDBEngineSpec, KustoKqlEngineSpec, KustoSqlEngineSpec, KylinEngineSpec, MariaDBEngineSpec, MonetDbEngineSpec, MongoDBEngineSpec, AzureSynapseSpec, MssqlEngineSpec, MySQLEngineSpec, NetezzaEngineSpec, OceanBaseEngineSpec, OcientEngineSpec, OracleEngineSpec, ParseableEngineSpec, PhoenixEngineSpec, PinotEngineSpec, PostgresEngineSpec, PrestoBaseEngineSpec, PrestoEngineSpec, RedshiftEngineSpec, RisingWaveDbEngineSpec, ShillelaghEngineSpec, SingleStoreSpec, SnowflakeEngineSpec, SolrEngineSpec, SparkEngineSpec, SqliteEngineSpec, StarRocksEngineSpec, SupersetEngineSpec, SybaseEngineSpec, TDengineEngineSpec, TeradataEngineSpec, TimescaleDBEngineSpec, TrinoEngineSpec, VerticaEngineSpec, YDBEngineSpec, YugabyteDBEngineSpec]
