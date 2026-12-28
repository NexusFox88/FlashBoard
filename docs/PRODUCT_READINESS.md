# Deployment requirements

FlashBoard 0.8.1 runs as a single service. Your backend authenticates viewers and signs their access. Plan for one metadata writer and a maintenance window for upgrades. Multi-replica failover is unsupported.

[Run the first dashboard](FIRST_DASHBOARD.md) · [Deploy the service](DEPLOYMENT.md) · [Upgrade an existing installation](UPGRADE.md)

## Decide whether one service fits

Can you tolerate a maintenance window while a single writer is replaced? Can you recover encrypted connection metadata and reconnect a scoped reader within that window? Rehearse a [restore](METADATA_STORAGE.md) against an isolated instance and time a real viewer read. If the requirement is uninterrupted multi-writer failover, this deployment model does not meet it.

## What you can use

- [Order actions and private return links](EMBEDDING.md#open-an-order-from-a-dashboard-row) with application-owned authorization and bookmark storage. An opaque reference alone never grants access.

- Versioned CLI, schema, client and React packages, plus base/native/Trino container profiles for AMD64 and ARM64.
- Skill, CLI, API and stdio MCP authoring; scoped, expiring service credentials separate modeling, querying, embedding and publication permissions.
- Registered table and supported SQL datasets; reusable semantic metrics, declared grain checks and bounded related dimensions. Features vary by connector: inspect the live capability inventory.
- Interactive iframe/React charts, dates, comparison drill with separate period details, mapped filters, drill paths, source rows, CSV, selection history and opt-in explanations.
- Required editing versions, bounded definition history, dependency-aware drafts, signed iframe review (five minutes maximum), atomic publication and whole-component rollback.
- [Host toolbar and viewer permissions](EMBEDDING.md#drive-a-comparison-from-your-application) for signed iframes. Change filters and comparison dates in one request, check which charts ran and limit details and exports per viewer.
- Host-owned identity and row policies, OIDC integration example, renewal and individual/login-group session revocation.
- Request IDs, queue/execution timing, cancellation, private author diagnostics and per-identity query quotas.

## Deployment boundaries

| Boundary               | What it means for your application                                                                                                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One service writer     | JSON and transactional SQLite metadata both require exclusive ownership of the data directory. Do not share it between replicas.                                                                                                                        |
| Host-owned users       | FlashBoard service credentials are integration identities, not customer memberships. Your backend authenticates customers and derives their scope.                                                                                                      |
| Process-local capacity | Query queues, quotas and run diagnostics are bounded and local to one process; they are not distributed monitoring or durable telemetry.                                                                                                                |
| Explicit models        | No arbitrary viewer SQL, cross-connection semantic joins or automatic proof that a business formula is correct. Check source totals.                                                                                                                    |
| Bounded results        | Query, export, history and publication limits are deliberate. Measure your workload rather than assuming a driver certifies every database feature.                                                                                                     |
| Operational controls   | Deploy TLS, appropriate network access, backups and monitoring. Enable [operation collection](QUERY_RUNTIME.md#collect-operations) to export bounded events to your collector. Hot signing-key reload, HA and distributed admission remain future work. |

The generated local demo has a fixed policy and no login. The generated OIDC host demonstrates a complete authenticated flow; its in-memory login store must be replaced for replicated application hosting. CI uses an isolated HTTPS identity provider, not live accounts with every commercial vendor.

## What the release checks cover

Release gates require source-matched independent distribution, connector runtime and onboarding CI. Public acceptance installs npm packages and anonymously pulls images on AMD64/ARM64, without building FlashBoard source. See [release evidence](RELEASING.md#download-flashboard) and [test scope](TESTING.md). These controlled checks do not replace independent, unassisted customer onboarding, sustained workload tests or a production security assessment.

Backups include authorization state. Restoring an older backup cannot preserve later revocations: rotate the signing key without overlap, revalidate grants and issue fresh sessions before reopening access. See [session recovery](EMBEDDING.md#end-access-immediately).
