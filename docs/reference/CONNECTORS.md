# Database capabilities

Use this page to check behavior that can affect your queries or deployment. For connection strings and credentials, start with [database setup](../DATA_SOURCES.md).

## Read a capability in context

A driver, a working connection and a supported operation are three separate checks. For example, SQL Server has a native connection recipe. That alone does not enable a custom SQL dataset on that route.

1. Use `flashboard connectors` to inspect **this service image**.
2. Use `flashboard connections connector CONNECTION_ID` to identify the **saved route**. Inspect `sql` before [authoring SQL](../SQL_AUTHORING.md).
3. Run `flashboard catalog CONNECTION_ID` to check **this reader's visibility**. Confirm numeric types, timestamp semantics and a tenant key before saving a dataset.

If inventory and the saved route disagree after an upgrade, restore the compatible image and investigate the connection profile before changing credentials.

## Check your running instance

```sh
npx --no-install flashboard connectors
npx --no-install flashboard connections connector CONNECTION_ID
```

The first command lists installed routes. The second identifies the connector used by a saved connection. The response includes supported aggregates, filters, time grains and row limits. A missing capability means you should check support before authoring that operation; `capabilities: null` means unknown, not unrestricted.

## Check SQL authoring separately

Look for `sql: {"dialect":"postgres","preview":true}` on `connections connector CONNECTION_ID`. This is separate from structured-query `capabilities`; the SQL compiler and database must still be available. Version 0.8.1 supports SQL on native PostgreSQL, SQLite, DuckDB, MySQL-family, ClickHouse and Trino routes, plus extracted PostgreSQL/psycopg2, SQLite/pysqlite and DuckDB. The three extracted SQL routes also support same-statement semantic grain checks. Native SQL Server and other extracted routes do not support SQL authoring. See [SQL authoring](../SQL_AUTHORING.md) for setup, parameter security and driver metadata limits.

## Choose a runtime

| Image tag      | Included drivers                        | Configuration                                                |
| -------------- | --------------------------------------- | ------------------------------------------------------------ |
| `0.8.1-native` | All 11 named engines below              | Uses the URI recipes in the database setup guide.            |
| `0.8.1`        | Extracted PostgreSQL, SQLite and DuckDB | Generated deployment default; uses extracted driver options. |
| `0.8.1-trino`  | Extracted base drivers plus Trino       | Uses extracted driver options and instance schema selection. |

Changing the image does not migrate saved connection strings or datasets. Check compatibility and back up metadata first. See [installation](../REGISTRY_INSTALL.md) for a new instance.

## Engine-specific considerations

The following describes the native profile. Real-engine testing covers the named systems; it does not automatically cover every hosted variant or compatible protocol.

| Engine       | What to account for                                                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL   | Other PostgreSQL-wire systems such as Redshift are not interchangeable verified targets.                                                                |
| MySQL        | Uses the selected database. TLS verification is enabled by default; MariaDB has its own route.                                                          |
| MariaDB      | Use `mariadb://`, with its own statement timeout behavior. ColumnStore is not covered.                                                                  |
| TiDB         | Use `tidb://` and a SELECT-only account. Distributed TiKV/TiFlash topologies are not covered by the local-engine fixture.                               |
| StarRocks    | Internal catalog supported; external catalogs and multi-node behavior need separate validation.                                                         |
| Apache Doris | Internal catalog supported. External catalogs and other server versions need separate validation.                                                       |
| ClickHouse   | HTTPS uses `clickhouses://`. Account policy must permit the query's read-only resource settings.                                                        |
| Trino        | Use an explicit catalog. HTTPS/basic authentication is supported; OAuth and Kerberos are not implemented. Federation depends on the configured catalog. |
| SQL Server   | SQL Server 2022+, SQL authentication. Integrated authentication and Azure AD are not implemented.                                                       |
| SQLite       | Existing service-side file only. No remote SQLite service or automatic epoch-timestamp conversion.                                                      |
| DuckDB       | Existing service-side file only. No MotherDuck, arbitrary file URLs or automatic extension loading.                                                     |

Snowflake, BigQuery and Databricks are not supported simply because their names appear in extracted connector source. Check the installed runtime and an engine-specific setup path before choosing FlashBoard for those sources.

## Query behavior

| Feature         | Behavior to design around                                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Results and CSV | At most 1,000 rows per query. Check `truncated`; export is not a full database dump.                                                                  |
| Time grouping   | UTC; hour, day, week, month, quarter and year. Weeks start Monday. No configurable reporting timezone or automatic missing-bucket filling.            |
| Numeric values  | Large integers and exact decimals can arrive as strings. Do not blindly convert them to JavaScript numbers. Ratios and some averages are approximate. |
| Text search     | `contains` is literal and case-sensitive. It does not interpret SQL wildcards, normalize Unicode or perform full-text search.                         |
| Pagination      | Offset pagination requires stable ordering. It does not provide a snapshot across requests.                                                           |
| Joins           | Registered same-connection LEFT/INNER joins. No cross-connection joins or automatic cardinality inference; repeated keys can multiply totals.         |
| Authorization   | Signed row restrictions remain in effect for filtering, pagination and CSV. A UI filter is not an access rule.                                        |

Supported operations are advertised by the running connector and checked before execution. Source types and database permissions can still make a valid query fail. Read-only grants remain necessary even when an adapter uses read-only sessions.

## Diagnose a rejected query

First inspect the error code and any safe diagnostic details. `UNSUPPORTED_QUERY` points to a capability mismatch. `DATABASE_ERROR` can indicate permissions, TLS, timeouts, changed source tables or resource limits; unrecognized failures remain `unknown` rather than exposing the driver message.

Retry the failing stage after correcting the cause. Do not change databases, remove row policies or disable certificate verification just to obtain a successful response. See [troubleshooting](../TROUBLESHOOTING.md).

For exact test versions and coverage, see [testing](../TESTING.md). Contributors extending the runtime can consult [adapter implementation notes](../CONNECTOR_REFERENCE.md); these are not required for connecting a database.

## Runtime grain capability

`capabilities.semanticGrainGuard` is true for the native PostgreSQL, DuckDB and SQLite routes. It enables `grain.enforce: true` on semantic views, rejecting duplicate/NULL grain keys in the same statement as each semantic query. It does not infer relationship cardinality or fix an incorrect JOIN. Other routes currently reject enforced queries; author-only checks retain their explicitly reported fallback consistency. See [runtime grain checks](../SEMANTIC_VIEWS.md#reject-incorrect-grain-during-execution).
