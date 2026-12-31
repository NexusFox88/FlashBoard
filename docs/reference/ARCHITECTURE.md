# Architecture

Your application owns login and workspace permissions. Choose where to run each report.

- **Inside a Node.js app** use the [in-process SDK](../COMPONENTS.md). Keep the model in code, check membership for every request and pass SQL with its bindings to your own database driver. React receives chart results. This path needs no catalog, session issuer or FlashBoard service.
- **With the FlashBoard service** use saved dashboards, iframe sessions and publication controls. The diagram below follows this deployment.

![FlashBoard data architecture](../brand/architecture.svg)

## Follow a single number

Trace the US bar in the [orders report](../AGENT_EMBEDDING.md) backwards. The browser renders 2,600 from a grouped result. PostgreSQL sums amounts after the service applies the Acme policy. The server learned Acme from the signed viewer grant. The application chose that grant using its current membership record.

Change the chart to a table and only the presentation changes. Change the country and the service must evaluate a new query. Change membership and the host must revisit authorization, including grants it has already issued.

## Who does what?

| Component                                | Responsibility                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| Your Claude, Codex or other coding agent | Inspect the schema, define metrics, save charts and integrate the result.                    |
| Skill and CLI                            | Give the agent a repeatable authoring interface and private configuration loading.           |
| FlashBoard service                       | Discover data, validate structured queries, save definitions and enforce embed restrictions. |
| Your database                            | Store and execute against the reporting data using a read-only account.                      |
| Your application backend                 | Authenticate users, derive row permissions and request short-lived sessions.                 |
| Embedded renderer                        | Display charts, apply viewer filters and export the authorized result.                       |

There is no model runtime inside FlashBoard. Your agent uses its existing provider and tools; production dashboard viewing does not require an agent session.

## Author once, query when viewed

The agent registers a connection and a dataset containing the reporting fields. It saves a dashboard definition referencing that dataset. FlashBoard stores these definitions and encrypted source credentials in its metadata volume.

When someone opens the dashboard, the renderer requests each saved chart's result. FlashBoard combines its query with the viewer's filters and the session's row restrictions, then executes against the source database. It returns bounded result data to the renderer. It does not copy the source database into a warehouse of its own.

## Application identity stays in your app

Your backend verifies the signed-in user before issuing an embed session. The session is limited to one dashboard, an expiry, allowed renderer origins and row restrictions. The browser receives that session, never a database password or admin credential.

A viewer can change an interactive filter, but cannot remove the signed row restrictions. Updates to the saved dashboard invalidate old sessions. The generated host renews sessions; your integration must clear the embedded view when a user logs out or loses access.

## Deployment shape

Run one FlashBoard service with a persistent metadata volume, alongside your application's backend. Give the service network access to reporting databases, or read-only mounts for SQLite and DuckDB files. The current metadata store has a single writer; sharing its directory between replicas is not supported.

Use an iframe for a separate analytics view or the React renderer for component integration. Both use the same service and authorization model. See [deployment](../DEPLOYMENT.md) for HTTPS, origins and backups, and [API and SDK](API.md) for session creation.
