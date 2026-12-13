# Choose and configure your data source

Start here before installing a driver. These are the 11 named adapters with real-engine verification in the project; the exact test scope differs by engine. The running service's connectors command is authoritative for what your deployment actually contains. See [tested versions and limits](https://flashboard.mintlify.site/connector-reference) for version and operation limits.

## Pick a deployment profile

| Published image tag | Included route families                      | When to use                                          |
| ------------------- | -------------------------------------------- | ---------------------------------------------------- |
| 0.2.0               | Extracted PostgreSQL, SQLite, DuckDB drivers | Default Skill deployment                             |
| 0.2.0-trino         | Default extracted drivers plus Trino         | Existing extracted-runtime deployments needing Trino |
| 0.2.0-native        | The 11 native adapters listed below          | The explicit URI recipes on this page                |

**The recipes below target the native profile.** Extracted SQLAlchemy routes and options differ; do not mix these URI options with an extracted-runtime connection. For an existing deployment, inspect connectors and connections connector ID before changing anything. Never switch profiles underneath saved connections without validating migration compatibility.

For a **new** service, let your agent run flashboard deploy analytics-service. Before starting it, edit analytics-service/compose.yaml: set image to ghcr.io/nexusfox88/flashboard:0.2.0-native and remove UPSTREAM_SCHEMAS and UPSTREAM_TIMEOUT_MS from the service environment. Keep the generated instance keys, metadata volume and all security settings. Then run:

```sh
docker compose --project-directory analytics-service pull
docker compose --project-directory analytics-service up -d
```

## Need a SQL dataset?

For a registry-only **0.2.0** installation, use the native profile above and check the connection's `sql` descriptor before authoring SQL. The default extracted image supports structured table queries but not SQL datasets in that release. Source builds on main after 0.2.0 also enable SQL datasets on extracted PostgreSQL, SQLite and DuckDB. See [SQL setup and version boundaries](https://flashboard.mintlify.site/sql#1-check-your-connection); other extracted routes remain unsupported for SQL authoring.

## Find your database

| Database   | Configuration                    | Default image?                                    |
| ---------- | -------------------------------- | ------------------------------------------------- |
| PostgreSQL | [PostgreSQL recipe](#postgresql) | Extracted route available; recipe uses native     |
| MySQL      | [MySQL recipe](#mysql)           | Use native recipe or documented alternate profile |
| MariaDB    | [MariaDB recipe](#mariadb)       | Use native recipe or documented alternate profile |
| TiDB       | [TiDB recipe](#tidb)             | Use native recipe or documented alternate profile |
| StarRocks  | [StarRocks recipe](#starrocks)   | Use native recipe or documented alternate profile |
| Doris      | [Doris recipe](#doris)           | Use native recipe or documented alternate profile |
| ClickHouse | [ClickHouse recipe](#clickhouse) | Use native recipe or documented alternate profile |
| Trino      | [Trino recipe](#trino)           | Use native recipe or documented alternate profile |
| SQL Server | [SQL Server recipe](#sql-server) | Use native recipe or documented alternate profile |
| SQLite     | [SQLite recipe](#sqlite)         | Extracted route available; recipe uses native     |
| DuckDB     | [DuckDB recipe](#duckdb)         | Extracted route available; recipe uses native     |

## Keep credentials private

Save the selected URI as FLASHBOARD_CONNECTION_STRING in your application's .flashboard.env, restricted to the owner and excluded from Git. Replace all example hosts, database names and credential placeholders locally. Percent-encode username/password components; do not encode the whole URI or paste it into chat.

The service resolves database hostnames. In Docker Desktop, a database on your laptop typically needs host.docker.internal, not localhost. Linux requires a reachable hostname or an explicit host-gateway mapping. A remote database may need a firewall/IP allowlist for the service's egress address.

## PostgreSQL

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="postgresql://reader:REPLACE_PASSWORD@db.example.com:5432/analytics?sslmode=verify-full"
```

**Access and network:** SELECT on reporting tables and USAGE on the intended schemas. Use the server CA configuration required by your PostgreSQL provider.

**Boundary:** PostgreSQL-wire compatibility does not certify Redshift or other products.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## MySQL

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="mysql://reader:REPLACE_PASSWORD@db.example.com:3306/analytics?tls=verify"
```

**Access and network:** SELECT-only account; TLS certificate verification is enabled. Private CAs use NODE_EXTRA_CA_CERTS in the service.

**Boundary:** MySQL only; MariaDB and analytic wire-compatible engines have separate routes.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## MariaDB

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="mariadb://reader:REPLACE_PASSWORD@db.example.com:3306/analytics?tls=verify"
```

**Access and network:** SELECT-only account; verified TLS. The adapter applies MariaDB statement limits.

**Boundary:** ColumnStore and distributed topologies are not certified.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## TiDB

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="tidb://reader:REPLACE_PASSWORD@db.example.com:4000/analytics?tls=verify"
```

**Access and network:** SELECT-only account; verified TLS. Use the TiDB route rather than mysql.

**Boundary:** CI covers TiDB SQL with unistore, not distributed TiKV/TiFlash.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## StarRocks

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="starrocks://reader:REPLACE_PASSWORD@fe.example.com:9030/analytics?tls=verify"
```

**Access and network:** SELECT-only account and the FE MySQL-compatible query port. The service must reach the FE endpoint.

**Boundary:** Verified internal-catalog workload; external catalogs require separate validation.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## Doris

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="doris://reader:REPLACE_PASSWORD@fe.example.com:9030/analytics?tls=verify"
```

**Access and network:** SELECT-only account and FE query port. The shipped native runtime includes the required protocol patch.

**Boundary:** Verified internal-catalog workload; external catalogs require separate validation.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## ClickHouse

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="clickhouses://reader:REPLACE_PASSWORD@db.example.com:8443/analytics"
```

**Access and network:** HTTPS endpoint, SELECT-only grants on reporting tables and permission to apply query settings (for example readonly=2).

**Boundary:** Cloud, older versions and distributed-table topologies are not separately certified.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## Trino

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="trinos://reader:REPLACE_PASSWORD@coordinator.example.com:8443/reporting"
```

**Access and network:** HTTPS coordinator, catalog in the URI path, and SELECT-only access. Passwords require TLS.

**Boundary:** OAuth, Kerberos and client certificates are not supported. A working coordinator does not certify every lakehouse catalog.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## SQL Server

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="mssql://reader:REPLACE_PASSWORD@db.example.com:1433/analytics?tls=verify"
```

**Access and network:** SQL authentication, SELECT-only grants and a verified server certificate.

**Boundary:** Windows/Entra authentication is not implemented. tls=trust is only an explicit local self-signed test exception.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## SQLite

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="sqlite:///sources/analytics.db"
```

**Access and network:** An existing regular database file mounted read-only into the service. Use a stable snapshot when another process writes the original.

**Boundary:** Remote libSQL/Turso, encryption and extension-dependent views are not supported.

Add a read-only bind mount alongside the existing metadata volume in compose.yaml, for example ./reporting:/sources:ro. Place the database snapshot in analytics-service/reporting/. The URI path is inside the container, not the laptop path. Do not replace or remove the metadata mount.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## DuckDB

**Runtime:** 0.2.0-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="duckdb:///sources/analytics.duckdb"
```

**Access and network:** An existing database file mounted read-only into the service. Prefer a stable snapshot rather than a concurrently written file.

**Boundary:** Remote MotherDuck, arbitrary Parquet/CSV URLs and extension auto-install are not supported.

Add a read-only bind mount alongside the existing metadata volume in compose.yaml, for example ./reporting:/sources:ro. Place the database snapshot in analytics-service/reporting/. The URI path is inside the container, not the laptop path. Do not replace or remove the metadata mount.

**Verify:** follow the shared checks below, then compare one bounded query with a known source value before saving a dashboard.

## Verify the selected connector

Ask your agent to run these through the installed Skill runner (credentials load privately):

```text
doctor
connectors
connect Reporting
connections connector CONNECTION_ID
catalog CONNECTION_ID
```

Reuse a saved connection instead of creating it again. Save the returned ID; if connect reports CONNECTION_SETUP_INCOMPLETE, use its saved ID and resume command. Inspect catalog fields, register a dataset, run datasets check ID and query validate query.json, then execute a bounded query. Connection success alone does not verify numeric results, row permissions or embedding.

## Database not listed?

Snowflake, BigQuery, Databricks, Redshift, SingleStore, Presto and other vendor families may appear in extracted source inventories. That does not mean the published images contain a working driver or a verified full workflow. Do not substitute another product's wire-compatible URI. Inspect the running inventory and [reuse/support boundaries](https://github.com/NexusFox88/FlashBoard/blob/main/docs/CONNECTOR_REUSE.md), then request or validate the required runtime before connecting production data.
