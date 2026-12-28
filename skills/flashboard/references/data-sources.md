# Choose and configure your data source

Which service will open the connection? Check that service first. A successful login from your laptop tells you little about the network, trust store or mounted files inside a container.

- **I already have a service.** Run `flashboard connectors`. For a saved connection, run `flashboard connections connector CONNECTION_ID` before changing its URI. Match the driver family as well as the database name.
- **I am starting from scratch.** Choose a profile below, then jump to your engine. The eleven examples use native drivers. Check [tested versions and limits](https://flashboard.mintlify.app/connector-reference) before choosing a SQL authoring workflow.

## Pick a deployment profile

| Published image tag | Included route families                      | When to use                                          |
| ------------------- | -------------------------------------------- | ---------------------------------------------------- |
| 0.8.1               | Extracted PostgreSQL, SQLite, DuckDB drivers | Default service profile                              |
| 0.8.1-trino         | Default extracted drivers plus Trino         | Existing extracted-runtime deployments needing Trino |
| 0.8.1-native        | The 11 native adapters listed below          | The explicit URI recipes on this page                |

**The recipes below target the native profile.** Extracted SQLAlchemy routes and options differ; do not mix these URI options with an extracted-runtime connection. For an existing deployment, inspect connectors and connections connector ID before changing anything. Never switch profiles underneath saved connections without validating migration compatibility.

For a **new** service, choose the source first and follow the [installation guide](https://flashboard.mintlify.app/installation#3-choose-the-image-before-starting). It includes the exact native image digest, profile settings and checks. Return here once the selected engine appears in the connector inventory.

## Need a SQL dataset?

The **default 0.8.1 image** supports SQL datasets on extracted PostgreSQL, SQLite and DuckDB. The native profile also supports SQL on its documented PostgreSQL, SQLite, DuckDB, MySQL-family, ClickHouse and Trino routes. Inspect `connections connector CONNECTION_ID` for its `sql` descriptor. See [SQL setup and supported routes](https://flashboard.mintlify.app/sql#1-check-your-connection); other extracted routes and native SQL Server remain unsupported for SQL authoring.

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

The application operator supplies the connection URI privately as FLASHBOARD_CONNECTION_STRING through the project environment. Keep the file owner-only and outside version control. Replace example hosts and database names locally. Percent-encode individual username and password components only. The runner resolves the value internally. Never put credentials in a prompt or a command argument.

The service resolves database hostnames. In Docker Desktop, a database on your laptop typically needs host.docker.internal, not localhost. Linux requires a reachable hostname or an explicit host-gateway mapping. A remote database may need a firewall/IP allowlist for the service's egress address.

### Check the target before you import tables

Run the short SQL probes below **in your database console** using the reporting account and the same endpoint. Substitute a table you expect the account to read. These probes help diagnose configuration. The viewer API accepts structured queries only.

## PostgreSQL

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="postgresql://reader:REPLACE_PASSWORD@db.example.com:5432/analytics?sslmode=verify-full"
```

**Access and network:** SELECT on reporting tables and USAGE on the intended schemas. Use the server CA configuration required by your PostgreSQL provider.

**Boundary:** PostgreSQL-wire compatibility does not certify Redshift or other products.

Run `SELECT current_database(), current_user, current_schema()`. The path selects a database. If orders live in `sales.orders` and the current schema is `public`, check schema usage and table read access before changing the database path.

## MySQL

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="mysql://reader:REPLACE_PASSWORD@db.example.com:3306/analytics?tls=verify"
```

**Access and network:** SELECT-only account; TLS certificate verification is enabled. Private CAs use NODE_EXTRA_CA_CERTS in the service.

**Boundary:** MySQL only; MariaDB and analytic wire-compatible engines have separate routes.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

Run `SELECT DATABASE(), CURRENT_USER()`. Compare the matched account and database with the grants for your reporting reader. A local login may match a different account from a container login.

## MariaDB

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="mariadb://reader:REPLACE_PASSWORD@db.example.com:3306/analytics?tls=verify"
```

**Access and network:** SELECT-only account; verified TLS. The adapter applies MariaDB statement limits.

**Boundary:** ColumnStore and distributed topologies are not certified.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

Run `SHOW COLUMNS FROM analytics.orders`. Look at the type of the money column before choosing a metric. A formatted currency string needs a numeric reporting column before you can sum it.

## TiDB

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="tidb://reader:REPLACE_PASSWORD@db.example.com:4000/analytics?tls=verify"
```

**Access and network:** SELECT-only account; verified TLS. Use the TiDB route rather than mysql.

**Boundary:** CI covers TiDB SQL with unistore, not distributed TiKV/TiFlash.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

Run `SELECT DATABASE(), VERSION()`. Verify that your SQL endpoint points to the intended TiDB cluster. Keep the `tidb` scheme even if your desktop client labels the connection MySQL.

## StarRocks

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="starrocks://reader:REPLACE_PASSWORD@fe.example.com:9030/analytics?tls=verify"
```

**Access and network:** SELECT-only account and the FE MySQL-compatible query port. The service must reach the FE endpoint.

**Boundary:** Verified internal-catalog workload; external catalogs require separate validation.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

Run `SHOW TABLES FROM analytics`. Use the front end's MySQL query endpoint. A healthy HTTP console on the same host cannot confirm that the service can reach the query port.

## Doris

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="doris://reader:REPLACE_PASSWORD@fe.example.com:9030/analytics?tls=verify"
```

**Access and network:** SELECT-only account and FE query port. The shipped native runtime includes the required protocol patch.

**Boundary:** Verified internal-catalog workload; external catalogs require separate validation.

If the server has no TLS, ?tls=disabled is an explicit exception for trusted local transport only; do not use it as a generic connection fix. MySQL caching_sha2_password on plaintext additionally requires a trusted serverPublicKey; see the technical connector reference.

Run `SELECT COUNT(*) FROM analytics.orders WHERE 1 = 0`. Expect a single zero. This checks table resolution and read access through the front end without returning any orders. Check a known order separately to verify data freshness.

## ClickHouse

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="clickhouses://reader:REPLACE_PASSWORD@db.example.com:8443/analytics"
```

**Access and network:** HTTPS endpoint, SELECT-only grants on reporting tables and permission to apply query settings (for example readonly=2).

**Boundary:** Cloud, older versions and distributed-table topologies are not separately certified.

Run `SELECT currentDatabase(), currentUser()`. Use the HTTPS interface for `clickhouses`. If a native client connects but the service fails during negotiation, check the protocol on the configured port and the certificate hostname.

## Trino

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="trinos://reader:REPLACE_PASSWORD@coordinator.example.com:8443/reporting"
```

**Access and network:** HTTPS coordinator, catalog in the URI path, and SELECT-only access. Passwords require TLS.

**Boundary:** OAuth, Kerberos and client certificates are not supported. A working coordinator does not certify every lakehouse catalog.

Run `SHOW SCHEMAS FROM reporting`. The URI path here selects a catalog. Look for the schema in that catalog before choosing the table. A schema name in the catalog slot can fail even with a valid login.

## SQL Server

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="mssql://reader:REPLACE_PASSWORD@db.example.com:1433/analytics?tls=verify"
```

**Access and network:** SQL authentication, SELECT-only grants and a verified server certificate.

**Boundary:** Windows/Entra authentication is not implemented. tls=trust is only an explicit local self-signed test exception.

Run `SELECT DB_NAME(), USER_NAME()`. Check the database user mapped to the login. If the database is correct but a table is missing, compare `dbo.orders` with the schema exposed to that user.

## SQLite

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="sqlite:///sources/analytics.db"
```

**Access and network:** An existing regular database file mounted read-only into the service. Use a stable snapshot when another process writes the original.

**Boundary:** Remote libSQL/Turso, encryption and extension-dependent views are not supported.

Add a read-only bind mount alongside the existing metadata volume in compose.yaml, for example ./reporting:/sources:ro. Place the database snapshot in analytics-service/reporting/. The URI path is inside the container, not the laptop path. Do not replace or remove the metadata mount.

Run `PRAGMA table_info(orders)`. An empty result can mean a different file. Check the absolute path inside the service container and confirm that the read-only mount contains the expected database before registering a dataset.

## DuckDB

**Runtime:** 0.8.1-native.

```dotenv
FLASHBOARD_CONNECTION_STRING="duckdb:///sources/analytics.duckdb"
```

**Access and network:** An existing database file mounted read-only into the service. Prefer a stable snapshot rather than a concurrently written file.

**Boundary:** Remote MotherDuck, arbitrary Parquet/CSV URLs and extension auto-install are not supported.

Add a read-only bind mount alongside the existing metadata volume in compose.yaml, for example ./reporting:/sources:ro. Place the database snapshot in analytics-service/reporting/. The URI path is inside the container, not the laptop path. Do not replace or remove the metadata mount.

Run `DESCRIBE orders`. Inspect the mounted file from a read-only session. If another process owns the write lock, use a closed, consistent snapshot for reporting. Recheck decimal precision on the snapshot.

## Verify the selected connector

Run the following commands on the operator's machine. Skip `connect Reporting` if you have a connection ID. That command reads `FLASHBOARD_CONNECTION_STRING` and saves a new connection.

```sh
flashboard doctor
flashboard connectors
flashboard connect Reporting
flashboard connections connector CONNECTION_ID
flashboard catalog CONNECTION_ID
```

Reuse a saved connection instead of creating it again. Save the returned ID; if connect reports CONNECTION_SETUP_INCOMPLETE, use its saved ID and resume command. Inspect catalog fields, register a dataset, run datasets check ID and query validate query.json, then execute a bounded query. Connection success alone does not verify numeric results, row permissions or embedding.

### Check one total and one exclusion

In the [five-order project](https://flashboard.mintlify.app/agent-embedding), an operator can run this control in PostgreSQL.

```sql
SELECT country, SUM(amount) AS revenue
FROM orders WHERE tenant = 'acme'
GROUP BY country ORDER BY country;
```

Expect GB 1,400 and US 2,600. Compare those rows to the viewer response with the same scope. A total of 13,000 matches both accounts together. If an Acme viewer sees that value, stop and inspect the [server-issued row filter](https://flashboard.mintlify.app/row-level-security). A dashboard filter that a customer can clear cannot enforce that boundary.

## Database not listed?

Snowflake, BigQuery, Databricks, Redshift, SingleStore, Presto and other vendor families may appear in extracted source inventories. That does not mean the published images contain a working driver or a verified full workflow. Do not substitute another product's wire-compatible URI. Inspect the running inventory and [reuse/support boundaries](https://github.com/NexusFox88/FlashBoard/blob/main/docs/CONNECTOR_REUSE.md), then request or validate the required runtime before connecting production data.
