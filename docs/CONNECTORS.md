# Connect your data

Give your agent read-only access to your database. It can then discover your tables, check a query against real data, and build a dashboard in your app.

## Choose your database

Open your database’s setup guide for the connection string, permissions and service configuration.

| Your data lives in    | Setup guides                                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A relational database | [PostgreSQL](DATA_SOURCES.md#postgresql) · [MySQL](DATA_SOURCES.md#mysql) · [MariaDB](DATA_SOURCES.md#mariadb) · [SQL Server](DATA_SOURCES.md#sql-server) |
| An analytics engine   | [ClickHouse](DATA_SOURCES.md#clickhouse) · [StarRocks](DATA_SOURCES.md#starrocks) · [Apache Doris](DATA_SOURCES.md#doris)                                 |
| Distributed SQL       | [TiDB](DATA_SOURCES.md#tidb) · [Trino](DATA_SOURCES.md#trino)                                                                                             |
| A local database file | [DuckDB](DATA_SOURCES.md#duckdb) · [SQLite](DATA_SOURCES.md#sqlite)                                                                                       |

These 11 engines have real-engine tests. Available drivers depend on your service image; the setup guides specify which one to use. For a new service following these recipes, your agent selects the published `0.1.3-native` image before starting it.

**Using Snowflake, BigQuery, Databricks or another database?** There is no verified setup guide for those engines yet. Tell us your database and authentication method in a [GitHub issue](https://github.com/NexusFox88/FlashBoard/issues). Do not include credentials. See [version and feature coverage](reference/CONNECTORS.md) if you need to assess a specific deployment.

## Give your agent the connection

If you have not installed the Skill, start with the [quickstart](QUICKSTART.md). Then create a private `.flashboard.env` in your application’s project directory:

```dotenv
FLASHBOARD_CONNECTION_STRING="your-read-only-connection-uri"
```

Use the URI from your database’s setup guide, with your own credentials. Add `.flashboard.env` to `.gitignore` and restrict access with `chmod 600 .flashboard.env`. Give your agent the file path; keep the password out of chat.

For an existing FlashBoard instance, also set `FLASHBOARD_URL` and `FLASHBOARD_ADMIN_TOKEN` in that file. For a new local instance, have Docker running—the Skill guides your agent through service setup.

Then ask:

> Use the flashboard skill to connect my database. The read-only connection is in .flashboard.env. Reuse my existing FlashBoard service, or set up a local service with the matching database profile. Inspect the available tables and help me build a revenue dashboard in this app. Check the real schema before choosing fields, run a bounded query, and tell me which tables you used. Keep credentials out of output.

Replace “revenue dashboard” with your question: product usage, customer retention, inventory or another metric your data can answer.

## Know when it is working

Your agent should return a saved connection ID, the relevant tables and columns, and a successful query result. Ask it to compare a metric with a value you already know before building charts.

You do not need to read the database catalog yourself. The agent uses it to select real fields instead of guessing column names.

| Check                              | What it tells you                                         |
| ---------------------------------- | --------------------------------------------------------- |
| Service is reachable               | FlashBoard is running and your admin configuration works. |
| Database is connected              | The service can reach and authenticate to your source.    |
| Tables are visible                 | The reporting account can discover the data you want.     |
| A query returns the expected value | The chosen fields and calculation answer your question.   |

Once these checks pass, continue to [build and embed your dashboard](USER_GUIDE.md). Keep the saved connection: multiple dashboards can use it.

## If the connection fails

| What you see                       | What to check next                                                                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The database type is unavailable   | Ask your agent to inspect `connectors` and compare the running image with your setup guide.                                                                             |
| Connection refused or timed out    | Check the database address and firewall from the FlashBoard service. In Docker Desktop, a database on your laptop usually uses `host.docker.internal`, not `localhost`. |
| Authentication or permission error | Check the reporting account and its access to the intended database, schema and tables.                                                                                 |
| Certificate error                  | Configure the database’s trusted CA in the service. Keep certificate verification enabled.                                                                              |
| SQLite or DuckDB file not found    | Mount the file into the service and use its container path in the URI.                                                                                                  |
| Connected, but no useful tables    | Confirm the selected database/catalog and the account’s schema/table permissions.                                                                                       |

Ask the agent to fix the failing step and reuse the connection ID. It should not create duplicate connections or reset the service to retry. For command-level recovery, see [troubleshooting](TROUBLESHOOTING.md).

## Where your data goes

The agent authors the dashboard through FlashBoard’s CLI/API. The FlashBoard service connects to your database and executes bounded queries; the embedded dashboard receives the authorized results. Database credentials stay in backend configuration and encrypted service metadata, outside the iframe.

The agent may read catalog information and query results while verifying the dashboard. Use a reporting account limited to the data you want it to access, and follow your coding agent provider’s data policy.

For driver behavior, tested versions, query limits or custom adapters, open the [connector reference](reference/CONNECTORS.md).

Development native PostgreSQL/DuckDB/SQLite advertise `semanticLookups` for explicit one-hop semantic dimensions with mandatory runtime grain enforcement. The capability does not include composed SQL sources, target fixed predicates or arbitrary relationship traversal. Other adapters do not inherit this capability from ordinary JOIN support. See [related dimensions](SEMANTIC_VIEWS.md#group-an-existing-metric-by-a-related-dimension).
