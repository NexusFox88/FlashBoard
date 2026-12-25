# Give an agent limited access

Available in **0.6.0**. Keep the service, CLI and renderer on matching versions; see the [upgrade guide](https://flashboard.mintlify.app/upgrade).

Keep the bootstrap `ADMIN_TOKEN` with the operator. Issue a service credential to an agent or CI job with the operations and connection IDs it needs. A service credential is an administrative integration identity, not an embedded viewer identity: query access can read all registered data on its allowed connections, and `embeds:write` can choose viewer policies there. Continue using the host application's authenticated, tenant-scoped embed sessions for customers.

## Create a credential

With the bootstrap administrator configured, list connections and save the chosen IDs in `grant.json`:

```json
{
  "name": "Analytics authoring agent",
  "scopes": [
    "catalog:read",
    "datasets:read",
    "datasets:write",
    "dashboards:read",
    "dashboards:write",
    "queries:execute"
  ],
  "connectionIds": ["replace-with-an-existing-connection-id"],
  "expiresIn": 86400
}
```

```bash
flashboard credentials create grant.json /private/path/new-agent-token.json
flashboard credentials list
flashboard credentials revoke CREDENTIAL_ID
```

The create command reserves a **new** private file (0600) before requesting a token. It writes `{credential, token}` to that file, prints only the public credential and `tokenSaved: true`, and refuses to overwrite an existing file. Supply the token to the agent through your private environment/configuration using `FLASHBOARD_TOKEN`; never paste it into prompts or commit the file. The API/SDK returns it once at creation; later reads return no token or hash. If creation succeeds but the file cannot be saved, the error includes the credential ID so an operator can revoke it.

`flashboard schema serviceCredential` exposes the input JSON Schema. Cross-field constraints, connection existence and effective permission checks remain server-side validation. Valid lifetimes range from 60 seconds to 366 days; choose the shortest appropriate lifetime. The initial store supports up to 1,000 credential records, including revoked records; automatic retention/pruning is not implemented.

## Choose permissions

| Scope                         | Permitted operations                                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `operations:read` (main only) | [Collect terminal events](QUERY_RUNTIME.md#collect-operations) with a dedicated all-connections reader. Cannot be combined with other scopes. |
| `catalog:read`                | List accessible connections; test them; read their catalogs and connector descriptors                                                         |
| `connections:write`           | Create/update/delete connections; requires explicit `connectionIds: "*"`                                                                      |
| `datasets:read`               | List accessible datasets, check source drift, validate structured queries                                                                     |
| `datasets:write`              | Create/update/delete datasets; validate SQL on allowed connections                                                                            |
| `dashboards:read`             | List/read dashboards whose datasets are all accessible                                                                                        |
| `dashboards:write`            | Validate/create/update/delete accessible dashboards                                                                                           |
| `queries:execute`             | Query accessible datasets; chart queries also require `dashboards:read`; SQL preview also requires `datasets:write`                           |
| `embeds:write`                | Issue and revoke dashboard embed sessions on accessible sources                                                                               |
| `releases:read`               | Read drafts/releases; check or preview candidates with the additional scopes below                                                            |
| `releases:write`              | Create, edit and delete drafts without permission to modify live assets                                                                       |
| `releases:publish`            | Publish or roll back a validated dependency component                                                                                         |

Draft and release operations additionally require `datasets:read` and `dashboards:read`; check, preview, publish and rollback require `queries:execute`. No direct live-write scope is implied. See [the release permission matrix](RELEASE_WORKFLOW.md#author-and-publisher-permissions).

SQL dataset creation, updates and source checks execute validation queries: they additionally require `datasets:write` and `queries:execute`. Replacing credentials for a connection with SQL datasets requires those two scopes alongside `connections:write`; renaming a connection does not. SQL checking also retains `datasets:read`. See [SQL dataset workflow](SQL_AUTHORING.md).

Semantic-view reads, search and usage use `datasets:read`; creation, updates and deletion use `datasets:write`. Both enforce the underlying dataset connection scope. Semantic queries retain the normal query/dashboard scopes.

Schemas and connector capability inventory are available to authenticated service credentials. There is no implicit scope hierarchy: write does not automatically grant read or query. A credential cannot list, issue or revoke service credentials; those operations require the bootstrap administrator. Future API routes are denied until explicitly added to the scope map.

Connection IDs constrain inventories, catalogs, existing objects and newly submitted definitions. A dashboard mixing permitted and forbidden sources is inaccessible as a whole. A dataset cannot be moved to an unauthorized connection. Source-limited callers do not receive inaccessible dependency names in conflict errors. These are connection-level boundaries, not a project/tenant membership system or per-dashboard sharing model.

## API and SDK

| Operation            | Endpoint                              | SDK                              |
| -------------------- | ------------------------------------- | -------------------------------- |
| Issue once           | `POST /api/service-credentials`       | `createServiceCredential(input)` |
| List public records  | `GET /api/service-credentials`        | `listServiceCredentials()`       |
| Revoke, idempotently | `DELETE /api/service-credentials/:id` | `revokeServiceCredential(id)`    |

Clients authenticate with `Authorization: Bearer <token>`. Invalid, expired or revoked credentials return `401 UNAUTHORIZED`; insufficient action scope returns `403 INSUFFICIENT_SCOPE`; disallowed sources return `403 RESOURCE_FORBIDDEN`. Secrets are excluded from errors.

## Persistence, recovery and limits

Service credential hashes, grant definitions and revocation timestamps were introduced in metadata version 3. Current development format 25 adds release scopes and draft/release records. Historical formats migrate through the shared parser; older envelopes cannot carry newer scopes or records. Take a backup before accepting writes because older binaries cannot read the upgraded metadata. See [the current format and migrations](ARCHITECTURE.md) for the version history.

The implementation reuses Node's `crypto.randomBytes`, SHA-256 and constant-time comparison for high-entropy opaque credentials, Zod for schemas, and existing metadata transactions for persistence. It introduces no custom JWT scheme or copied authentication framework. Each request checks expiry/revocation; mutations recheck authorization against current state inside the write transaction. Resource resolution retains the request identity through Node's `AsyncLocalStorage` across asynchronous work.

Revoking a credential does not forcibly cancel existing database reads. Previously issued embed sessions have their own expiry and dashboard revocation lifecycle. Revoke them separately if required. Rotating the database encryption key leaves service credentials valid.

For a [backup restore](DEPLOYMENT.md#restore-into-a-separate-directory) in 0.6.0, the restore command disables all service credentials in the recovered copy. Review current grants and issue new credentials. Historical releases, raw directory copies and offline format migrations can retain the earlier credential state. Reconcile those grants in isolation.

## Verification

`tests/service-credentials.test.ts` runs JSON and SQLite stores against a real SQLite datasource. It checks allowed-source authoring/querying, forbidden-source catalogs/queries/mixed dashboards, independent action scopes, embedded row filters, private CLI output/no overwrite, persisted hashes, restart, expiry, revocation and revocation during an in-flight dataset mutation. This is not a claim of completed audit infrastructure, user membership, identity quotas or service HA.

## Publish a coordinated change

Use drafts to edit a dependency component without changing live definitions. Check and preview it, publish atomically, then renew host sessions; a release can be rolled back as a complete component when its versions still match. See [the full release workflow](RELEASE_WORKFLOW.md) for CLI/SDK/MCP and HTTP operations, separate draft/publisher scopes, fresh SQL validation context, conflicts and retention.
