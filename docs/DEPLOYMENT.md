# Single-service Node deployment

FlashBoard serves its compiled frontend and API from one Node process. Source deployment requires Node 22+, Python 3 and a C++ build toolchain for the native SQLite dependency, and access from the server to a supported reporting database. On Debian/Ubuntu install `python3 make g++`; on macOS install Xcode Command Line Tools and Python 3 before `npm ci`. A source-built container and Compose configuration are also provided below. For public AMD64/ARM64 images and installation without building source, use [the prebuilt deployment guide](REGISTRY_INSTALL.md).

## Test from three places

| Caller              | Test                                             | What failure usually narrows down                                                      |
| ------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Service container   | Read one permitted table with the reporting role | Private DNS, network access, database TLS or grants                                    |
| Application backend | Issue a session after login                      | Service address, issuer scope or membership lookup                                     |
| Customer browser    | Load the frame, change a filter and sign out     | Public HTTPS address, [allowed origins](embed/allowed-origins.md) or session lifecycle |

Run the browser test against the final public hostname. A successful server-to-server request cannot test frame policy.

## Build and run

```sh
npm ci
npm run build
npm run setup
npm start
```

Run `node scripts/setup.mjs --help` for usage without creating files. Setup accepts no positional arguments or mutation flags; unknown arguments such as --dry-run or --force fail before creating configuration.

Open http://localhost:4170. Setup creates secrets and configuration with private file permissions. Never commit .env. For an existing configuration, set STATIC_DIR=./apps/playground/dist and PUBLIC_APP_URL=http://localhost:4170 yourself; setup deliberately refuses to replace your keys.

For deployment set PUBLIC_APP_URL to the externally reachable HTTPS origin, e.g. https://analytics.example.com. Run behind your existing TLS reverse proxy, forwarding both UI and /api requests to PORT. Preserve Origin and Authorization headers. No special Vite proxy is needed. There is no automatic TLS certificate management. Avoid a subpath deployment; this build assumes the origin root.

STATIC_DIR is optional. Omit it for an API-only process serving a renderer hosted elsewhere. If set, startup fails if index.html is missing or resolves outside that directory. Static serving exposes only root, embed routes, assets, fonts and logo.svg. Hashed assets have long cache lifetimes; HTML is revalidated. API requests remain authenticated separately. HEAD is supported; unknown static paths return 404. The renderer supports an EMBED_PARENT_ORIGINS framing allowlist; the studio denies framing. Configure the parent policy explicitly for deployment (see below).

Server configuration:

| Variable       | Meaning                                                                |
| -------------- | ---------------------------------------------------------------------- |
| ADMIN_TOKEN    | Shared administrative secret, at least 32 characters                   |
| TOKEN_SECRET   | Embed signing secret, at least 32 characters                           |
| CONNECTION_KEY | 32 random bytes encoded as base64; encrypts saved database credentials |
| DATA_DIR       | Metadata directory; default setup uses ./.data                         |
| PORT           | Listening port; setup uses 4170                                        |
| PUBLIC_APP_URL | Public renderer origin used to build embed URLs                        |
| STATIC_DIR     | Built frontend directory; relative to process working directory        |

If your process manager injects environment variables, run `node apps/server/dist/index.js` directly instead of npm start. Set a fixed working directory or absolute paths. The server listens on the configured port; place network exposure behind the deployment's ingress/firewall policy. Use the process manager's restart and log collection facilities. GET /api/health is a basic process liveness check, not a database readiness or query-health check.

**FlashBoard 0.8.1** can require [independent release review](RELEASE_WORKFLOW.md#require-independent-verification-on-the-server) with `RELEASE_PROTECTION_DIR`. Enable this only after provisioning the baseline and sealing the local snapshots. Verify a draft check returns `binding` after every deployment. Keep the service configuration and verifier identity outside author control. A restart discards pending decisions.

## Persistence, backup and restore

The current metadata store is single-process. Do not run multiple API processes against one DATA_DIR. Keep the directory on durable storage. Source reporting tables remain in your database and are not copied into this store.

For a planned recovery, stop the writer and [create a portable backup](#compose-backup-and-restore-runbook). Store the original `CONNECTION_KEY` separately. Without it, you cannot decrypt the saved database credentials. A raw directory copy preserves access records as they were at backup time. Keep it isolated until you have reviewed access and rotated the administrator and signing secrets.

## Integration with a host application

Use the public origin for FLASHBOARD_IFRAME_ORIGIN and an API-reachable URL for FLASHBOARD_URL in the generated host. The host backend signs sessions after authenticating its user. The generic starter is loopback-only and has a fixed configured policy; move the signing handler into the real application's authenticated backend before public use.

## Limits

The bootstrap administrator controls a single service process. The service enforces per-identity query limits and records bounded diagnostics. The host owns login, tenant membership and session renewal. Plan for one writer, offline recovery and external monitoring. See [query diagnostics](QUERY_RUNTIME.md) for the available counters and limits.

## Verified metadata snapshots

Stop the writer. After building, run `npm run backup -- create /path/to/data /path/to/new-backup.json`. Keep the snapshot private and store the original `CONNECTION_KEY` separately. Load that key into the maintenance environment and run `npm run backup -- restore /path/to/backup.json /path/to/new-data-directory`. Both commands refuse existing destinations.

FlashBoard 0.8.1 supports a snapshot while the service runs. Stop the writer for cutover so that the backup includes the last write. Restore checks each saved connection with the original key before creating the directory. A missing or invalid key stops recovery. See [how to read the restore report](#restore-into-a-separate-directory) before starting the recovered service.

The checksum detects accidental damage. Recover only from a trusted backup. The service validates metadata structure and references and rejects unsupported versions. The snapshot covers definitions and asset history. Back up source databases separately.

## Single-writer directory protection

Each server acquires `DATA_DIR/.writer-lock` with exclusive file creation before loading metadata. A second server using the same directory refuses to start, even on a different port. This is a single-writer guard, not shared storage or high availability. Use a local persistent filesystem with reliable exclusive creation and atomic rename; network/distributed filesystems are unsupported. Older server versions without this guard must also be stopped before starting the current version.

The compiled server handles SIGINT/SIGTERM by stopping HTTP acceptance and draining work, then releasing the lock. Closing the HTTP server retains the lock until active handlers finish, including requests whose clients disconnected during database discovery. Library consumers must call `server.close()` and create a new server instance for each lifecycle; calling listen again on a closed or failed instance is rejected.

SIGKILL, process crashes and host failure can leave `.writer-lock`. Startup deliberately refuses to infer liveness from lock age, hostname or PID. Recovery:

1. Stop the service and all replicas/processes that can access this directory. Disable automatic restarts during inspection. Do not delete the lock while any writer may still be running.
2. Inspect `.writer-lock` (contains hostname, PID and creation time, no credentials), and back up the metadata directory and encryption key separately.
3. After confirming every writer is stopped, remove only `DATA_DIR/.writer-lock` and start one service instance. Existing metadata validation still runs; if it fails, restore a verified backup rather than deleting metadata.

An interrupted write may leave a UUID-suffixed `.tmp` file. Metadata loading uses only `metadata.json`; abandoned temporary files can be removed while the service is stopped. The backup tool captures committed metadata, not the writer lock. Never copy a live directory and assume that copying its lock permits concurrent writing.

## Metadata write failures

The metadata store serializes updates, synchronizes the private temporary file, atomically replaces `metadata.json`, then synchronizes its directory before acknowledging success. `METADATA_WRITE_FAILED` (HTTP 503) means replacement did not complete; memory remains unchanged and temporary-file cleanup is attempted. Repair storage availability/permissions before retrying.

`METADATA_COMMIT_UNCERTAIN` (HTTP 503) means replacement completed but its durability confirmation failed. Reads use the replacement state, and all subsequent writes return `METADATA_UNAVAILABLE` without executing their mutations. Do not blindly retry creates: the original operation may already be visible. Stop the service, inspect the storage failure, back up and read back the saved resources, then restart one instance after recovery. A power loss may still lose an unconfirmed replacement. This is not a rollback or a guarantee that a failed request made no change. `/api/health` remains process liveness, not storage readiness.

## Container deployment

Build from this repository using Docker Engine and the Compose plugin:

```sh
# Generate .env once. Requires only Node; npm dependencies are unnecessary for setup.
node scripts/setup.mjs
# Review PUBLIC_APP_URL in .env; use your externally reachable renderer origin.
docker compose up --build -d
```

If .env already exists, keep its keys; setup deliberately refuses to overwrite it. Open http://localhost:4170 for the default local deployment. Compose maps only the three secrets and PUBLIC_APP_URL from your configuration, and sets the correct container paths itself. Host DATA_DIR/STATIC_DIR from source setup are not reused inside the container. FLASHBOARD_PORT changes the loopback host port; update PUBLIC_APP_URL to match. For remote access, place your TLS ingress in front and configure its access to the container or host loopback port. Do not expose the shared administrator token in the consuming application.

The Dockerfile builds packages and the frontend in one stage and installs only production dependencies in a separate stage. Both stages compile native dependencies using Python, Make and C++; these build tools are excluded from the final runtime image. Runtime includes compiled packages, CLI templates, the built UI, licenses and the backup command; TypeScript sources, development dependencies, Git history, local test state and .env are excluded. It uses Node 22 on Debian/glibc, runs as UID/GID 1000 (`node`) and directly executes the server so shutdown signals reach it. Compose drops capabilities, enables no-new-privileges, makes the root filesystem read-only and supplies a temporary /tmp mount. The health check reports HTTP process liveness, not database/storage readiness. The 0.8.1 publication suite exercises Linux amd64 and arm64.

The named `metadata` volume is mounted at /data and persists across rebuilds and ordinary `docker compose down`. **Do not use `docker compose down -v` to upgrade: it deletes persisted metadata.** Keep the same CONNECTION_KEY and TOKEN_SECRET across upgrades. Use one replica per volume. A bind mount must already be writable by UID/GID 1000; don't make the whole image run as root to work around permissions. Graceful stop drains handlers and releases the metadata writer lock; forced termination follows the documented lock recovery procedure above. Restart policy does not automatically repair a stale lock.

Databases are not included in this Compose stack. Create connections through the same CLI/API using an address reachable **from the container**. `localhost` in a connection URI addresses that container, not the host database. On Docker Desktop, host.docker.internal is commonly available; on Linux, configure your Docker network or an explicit host-gateway mapping. This is deployment networking, not a PostgreSQL dependency. For DuckDB, mount the existing database file or snapshot read-only at a stable container path and register a duckdb:/// URI for that path. /tmp is ephemeral and is not appropriate for reporting data or metadata.

For an operator-managed environment without Compose, build with `docker build -t flashboard:local .`, then supply ADMIN_TOKEN, TOKEN_SECRET, CONNECTION_KEY and PUBLIC_APP_URL at runtime and mount writable durable storage at /data. Never pass those secrets as build arguments or bake .env into an image. Keep third-party licenses in installed dependencies and the bundled font license with assets.

Use the stopped-service procedure below. Copy the private snapshot off the service volume and store the connection key separately.

## Compose backup and restore runbook

Run from the same checkout directory and Compose project used to deploy the service. Keep the same private .env, driver profile and additional mount/network overrides. For the independent connector deployment, define this shell helper so every command uses the same files:

```sh
fbcompose() { docker compose -f compose.yaml -f compose.connectors.yaml "$@"; }
```

For a native deployment, define it as `fbcompose() { docker compose "$@"; }` instead. If you used `-p`, `--env-file` or more `-f` files when deploying, include those same options in the helper. Do not print `compose config` with real secrets into logs. Store FLASHBOARD_CONNECTOR_PROFILE and UPSTREAM_SCHEMAS in your protected deployment configuration when needed; an environment prefix on one earlier command does not persist them for future commands.

### Stop and snapshot

Choose a fresh snapshot filename for each run; the following example uses backup-before-upgrade.json. Stop application writes/traffic first, then execute each command only after the preceding one succeeds:

```sh
fbcompose stop flashboard
fbcompose run --rm --no-deps flashboard sh -c 'node scripts/backup.mjs create "$DATA_DIR" /data/backup-before-upgrade.json'
umask 077
fbcompose cp flashboard:/data/backup-before-upgrade.json ./backup-before-upgrade.json
chmod 600 ./backup-before-upgrade.json
```

The one-off container uses the configured metadata directory, including FLASHBOARD_DATA_DIR after a previous migration. It does not start the API or publish service ports. `cp` reads the shared volume through the stopped service container, so keep that container until the copy completes. Use a new local filename too: unlike the backup command, Docker cp may replace an existing destination. Copy the snapshot to protected storage outside the Docker host and separately preserve its CONNECTION_KEY. A snapshot left only in the same volume is not protection against loss of that volume. No reporting source data is included.

For a backup without a cutover, resume with `fbcompose start flashboard`. If stopping failed or left a writer lock, investigate before doing a restore or upgrade; do not delete a potentially live lock.

### Restore into a separate directory

Keep the service stopped. If restoring a snapshot stored elsewhere, copy it into the stopped container's shared volume using a fresh name, then use that path below. Never overwrite the only surviving snapshot. Restore into a directory that does not exist:

```sh
fbcompose run --rm --no-deps flashboard node scripts/backup.mjs restore /data/backup-before-upgrade.json /data/restored-before-upgrade
fbcompose run --rm --no-deps flashboard node scripts/metadata.mjs inspect /data/restored-before-upgrade --verify-key
```

The second command verifies that the configured CONNECTION_KEY authenticates the restored credentials. Neither command tests source database connectivity. If verification fails, preserve the original and restored directories and locate the matching key; do not generate a replacement key.

**In 0.8.1**, check the restore report before you restart. Only the new directory changes. The backup and original data directory stay intact.

| Field                        | What it counts                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `disabledServiceCredentials` | Service credentials newly revoked during restore. Previously revoked credentials stay revoked.             |
| `discardedEmbedSessions`     | Saved viewer session records removed from the recovered copy, including any expired records still present. |

Both counts can be zero. Older builds, raw copies and metadata migrations do not guarantee this cleanup. Review and revoke old grants in isolation before you open traffic.

Keep traffic closed through the following checks.

1. Set `FLASHBOARD_DATA_DIR=/data/restored-before-upgrade` in the private environment file. Retain that snapshot's `CONNECTION_KEY`. For SQLite, [migrate the restored JSON copy](METADATA_STORAGE.md#backup-restore-and-rotation) and select the migrated directory.
2. Replace `ADMIN_TOKEN` and `TOKEN_SECRET`. Set `PREVIOUS_TOKEN_SECRETS` to `[]` even if all saved sessions were discarded. Older signed tokens may have no stored session record.
3. Start exactly one writer with the new configuration.

```sh
fbcompose up -d --force-recreate flashboard
```

4. Check health, test each source connection and verify saved dashboard definitions. Confirm the previous admin token, service credentials and viewer sessions fail. Issue a fresh host credential with `embeds:write` limited to the required connections.
5. Test a controlled account whose membership was removed after backup. The host must check current membership and deny the session. For two authorized tenants, request new sessions through the host and compare each iframe with an independent source query.

Reopen traffic only when both totals and access checks pass. Keep the original directory and its matching configuration isolated until verification finishes. Once the new writer accepts changes, switching back loses those writes. Never run `docker compose down -v`. To recover from complete volume loss, provision a volume writable by UID 1000, transfer the snapshot and matching key securely and follow the same checks.

The backup CLI accepts exactly `create SOURCE TARGET` or `restore SOURCE TARGET`. It has no dry-run, force or overwrite flags; unknown/surplus arguments fail before creating anything. A running snapshot is a committed point-in-time view; a stopped snapshot is required for the operational cutover above.

## Offline connection encryption-key rotation

Use `scripts/rotate-connection-key.mjs` to re-encrypt saved connection credentials into a **new data directory**. The command preserves the source metadata bytes and all connection/dataset/dashboard IDs and revisions. It acquires exclusive ownership of the stopped source and the new destination, authenticates every credential under the old key before creating the destination, writes private files (directory 0700, metadata 0600), and synchronizes the file/directory before reporting success. Keys and plaintext connection strings are never printed or written by the command. No reporting database connection is needed during the migration.

For a source deployment:

1. Stop all writers and disable automatic restarts during maintenance. Back up the original data directory and its existing CONNECTION_KEY. Keep the old directory unchanged for rollback.
2. Supply CONNECTION_KEY and NEW_CONNECTION_KEY through your secret manager or private environment files. Both must be canonical base64 representations of 32 bytes and must differ. For local setup, create a new private file without printing its value:

   ```sh
   node --input-type=module -e 'import {randomBytes} from "node:crypto"; import {writeFileSync} from "node:fs"; writeFileSync(".env.rotation", "NEW_CONNECTION_KEY="+randomBytes(32).toString("base64")+"\n", {flag:"wx", mode:0o600});'
   ```

3. Build first, then rotate from the stopped directory into a path that does not exist:

   ```sh
   node --env-file=.env --env-file=.env.rotation scripts/rotate-connection-key.mjs ./.data ./.data-rotated
   ```

   With environment variables supplied externally, the equivalent is `npm run rotate:key -- SOURCE_DIR NEW_DIR`. Never put keys in positional arguments. The command returns a JSON summary with counts, not key values or decrypted credentials.

4. Update DATA_DIR and CONNECTION_KEY **together** in the deployment configuration: use the destination directory and the new key value. Keep TOKEN_SECRET unchanged if existing scoped sessions should remain valid. Start exactly one instance, test its connections and scoped dashboard queries, then enable normal traffic.
5. If validation fails before accepting new metadata writes, stop the new instance and restore the original directory/key pair. Once the new directory has accepted writes, the old directory is a stale snapshot; switching back would lose those later changes. Retain/retire old snapshots and their keys according to your backup policy.

For Compose, stop the service and inject NEW_CONNECTION_KEY into the maintenance shell through your secret manager, then run `docker compose run --rm --no-deps -e NEW_CONNECTION_KEY flashboard node scripts/rotate-connection-key.mjs /data /data/rotated`. The existing CONNECTION_KEY is inherited from the service configuration. After success, set CONNECTION_KEY to the new value and FLASHBOARD_DATA_DIR=/data/rotated in .env, then run `docker compose up -d --force-recreate`. FLASHBOARD_DATA_DIR overrides the container's metadata path; it must remain on the persistent /data volume. Keep the same volume and never use `down -v` for this operation. The original /data/metadata.json remains available for a rollback before new writes.

SOURCE_UNAVAILABLE means a lock/path/permission problem; stop writers and follow the existing lock-recovery procedure instead of deleting a live lock. CREDENTIAL_DECRYPTION_FAILED rejects a wrong old key or damaged ciphertext without creating a destination. TARGET_EXISTS refuses to overwrite any existing path. Other failures leave source metadata unchanged and attempt destination cleanup; after a crash or failed cleanup, inspect any incomplete destination before retrying with a fresh path. A crash can retain writer locks, requiring the same stopped-process recovery procedure as normal storage.

This is an offline rotation of encryption at rest. It preserves database passwords and signed session revisions. Database-password changes use connection updates; revoking all embed sessions requires rotating TOKEN_SECRET separately and removing all previous verification keys. Old backups remain encrypted under their old keys. Online rotation, secure erasure of old snapshots and managed secret-vault integration are not implemented.

## Restrict iframe parent websites

When the Node service serves the built frontend (STATIC_DIR configured), set a deployment-wide list of websites allowed to embed `/embed/:id`:

```dotenv
EMBED_PARENT_ORIGINS='["https://app.example.com","https://portal.example.com"]'
```

Restart after changing this setting. Node and Compose both pass this JSON array through to the frontend's `Content-Security-Policy: frame-ancestors ...` response header. The configuration accepts up to 50 HTTP(S) origins; it rejects credentials, non-root paths, query strings, fragments, wildcards and extra CSP directives. Origins are normalized and deduplicated; the combined origin list is limited to 4,096 characters. IPv6 literal host sources are not supported by this configuration; use a DNS hostname. `[]` produces `frame-ancestors 'none'` and disallows all framing. Unset or empty retains unrestricted embed framing for compatibility; explicitly configure the list for a public deployment. The studio `/` always sends `frame-ancestors 'none'`.

This list contains the **host application's origin**, such as https://app.example.com. Embed token `allowedOrigins` still contains the **renderer document origin**, such as https://bi.example.com, which calls the API. They serve different purposes; putting the host origin into a token does not enforce parent framing. The policy is shared by every dashboard on this server, not signed per session or per dashboard. All ancestor pages must satisfy the browser's CSP policy when iframes are nested. Direct top-level navigation is not blocked by frame-ancestors; tokens and row restrictions remain necessary.

A reverse proxy must preserve the CSP header and must not inject a conflicting X-Frame-Options or frame-ancestors policy. If the renderer is hosted separately (including the Vite development server), configure the header on that HTML-serving host; setting this API-server variable cannot change another server's response headers. CSP must be an HTTP response header, not an HTML meta tag. See the [browser policy reference](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors).

## Startup configuration validation

The server validates configuration before reading the frontend or acquiring the metadata-directory lease. ADMIN_TOKEN must be 32–4096 printable ASCII characters without spaces/control characters so it can be used in an HTTP Authorization header. TOKEN_SECRET must be 32–4096 characters. CONNECTION_KEY must be the canonical, padded Base64 encoding of exactly 32 bytes, matching the offline rotation tool; whitespace, ignored punctuation and omitted padding are rejected. `npm run setup` already generates conforming values.

PUBLIC_APP_URL accepts HTTP(S), normalizes the hostname/default port, and removes one final slash. It rejects embedded credentials, queries, fragments, literal whitespace and backslashes. A path prefix such as `https://bi.example.com/reporting` remains supported for a renderer behind an appropriately configured reverse proxy; this does not automatically mount the API/frontend under that prefix. PORT must be a decimal integer from 0 to 65535 (0 selects an ephemeral test port); blank, fractional, scientific-notation or signed environment values are rejected. Data/static paths must be nonempty and contain no NUL characters.

Errors name the invalid setting without echoing its supplied value. Previously tolerated malformed keys or frontend URLs may now prevent startup. Correct the representation of an existing connection key while preserving its decoded bytes; do not replace it with a newly generated key unless performing the documented migration/rotation, or existing saved credentials will become unreadable. These checks validate representation and usability, not secret entropy or network reachability.

## HTTP capacity and upload budgets

Each process defaults to 64 active HTTP handlers/responses (MAX_HTTP_REQUESTS, integer 1–1000), 256 sockets including those awaiting headers (MAX_HTTP_CONNECTIONS, integer 1–10000), and a 5000 ms JSON body-read deadline (BODY_TIMEOUT_MS, integer 50–15000). Existing 1 MiB body size, 10-second header timeout, 15-second request timeout and eight database-operation slots remain separate bounds. Invalid settings fail startup before metadata ownership is acquired. Environment values must use decimal integer digits, not whitespace or exponent notation.

At handler capacity, the server rejects immediately with 429 SERVER_BUSY and Retry-After: 1, then closes that connection; it does not retain a waiting request queue. This can also reject health, static and preflight requests while saturated. No proxy headers or IP-derived identities influence admission. At socket capacity, Node rejects the TCP connection before an HTTP response exists. Body deadline/size failures return 408 BODY_TIMEOUT or 413 BODY_TOO_LARGE and close the connection; content length is checked early and chunked uploads remain byte-counted.

A request slot remains occupied until both the handler and its response finish or close. Disconnecting a caller does not release a still-running database task or queued metadata mutation. Database/metadata lifecycle limits continue to apply; this adds no cancellation guarantee for a custom adapter. Clients may retry explicit capacity rejections with bounded backoff, but should not blindly replay writes after ambiguous network failure. Admission rejections happen before authorization, so cross-origin browsers may not expose their JSON body through CORS. The built-in SDK does not automatically retry writes.

These are per-process concurrency/upload controls, not per-user quotas, requests-per-minute rate limiting, distributed fairness or network-level denial-of-service protection. Use scoped service credentials and one metadata writer. Terminate public traffic through your deployment's proxy and configure its connection/upload limits to suit the installation.

## Offline metadata inspection and copy upgrade

Build the server before running maintenance. Stop every process using the source DATA_DIR. `npm run metadata -- inspect STOPPED_DATA_DIR` validates the envelope, resource structure and references, and reports source/target versions, counts and the SHA-256 of the source bytes without names, credentials or keys. Source version 0 means the original unversioned file; an explicit schemaVersion:0 is not supported. Inspect does not verify encrypted credentials unless `--verify-key` is supplied with CONNECTION_KEY in the environment. Successful verification authenticates stored ciphertext, not database connectivity or permissions.

`npm run metadata -- upgrade STOPPED_DATA_DIR NEW_DATA_DIR` requires the original CONNECTION_KEY, validates/authenticates the source before creating a destination, and writes a new versioned copy. It refuses existing destinations and active/stale writer locks. Files are private, fsynced with their directories, and source metadata bytes remain unchanged. The current format is 26. Historical supported envelopes are normalized by the shared parser; fields introduced after a historical format are rejected in that envelope. Keep the source copy before accepting new writes: older binaries cannot open the new format. There is no speculative migration of unknown/future versions. New formats require a separately implemented and verified migration.

The command uses the same schema normalization as server reads and preserves encrypted credential bytes, IDs and dashboard revisions. It does not rotate signing keys or revoke sessions. Start the service with the new DATA_DIR and the original CONNECTION_KEY; existing sessions continue only if TOKEN_SECRET and other authorization/deployment settings remain valid. Keep the stopped original for rollback before accepting new writes. Rolling back after new writes would discard those new changes; no bidirectional synchronization is performed.

The runtime image includes `node scripts/metadata.mjs`. Run it in an offline container with the data volume writable and keys supplied through your private environment file; a read-only volume cannot acquire the directory lease. Do not run it via exec against a running server's DATA_DIR. The operation is copy-based and never changes the configured running directory automatically. An interrupted run may leave an incomplete destination or a fail-closed lock requiring operator inspection. Existing backup/restore and key rotation use the same metadata parser and version constant.

## Bounded embed signing-key rotation

`TOKEN_SECRET` is the only key used to issue new sessions. Optional `PREVIOUS_TOKEN_SECRETS` is a JSON array of at most two verification-only entries, each with `secret` (32–4096 characters, distinct from every other key) and `expiresAt` (positive integer Unix seconds). The deadline may be at most one hour ahead when the server starts. An expired entry is accepted at startup but never used to verify requests. The default is `[]`.

For a routine rotation, retain the current signing secret privately, generate a new random TOKEN_SECRET, and add the former secret to PREVIOUS_TOKEN_SECRETS with a fixed deadline covering the intended overlap, at most one hour. Supply these through your deployment's secret manager or protected environment file; do not put real secrets in source control, agent prompts, browser code or command output. Restart the single service with the new configuration, keeping CONNECTION_KEY, DATA_DIR and ADMIN_TOKEN unchanged. Compose forwards the optional setting. Existing hosts renew through the same embed endpoint and receive sessions signed by the new key.

The JSON shape is `[{"secret":"YOUR_PREVIOUS_SECRET","expiresAt":UNIX_SECONDS}]`; replace both placeholders in private deployment configuration. This illustration is not a valid ready-to-use key. Calculate the absolute deadline once, rather than extending it on each restart. Remove expired entries during the next configuration update.

Every request checks the old key's deadline, so expiration requires no second restart. A token's own expiry, exact Origin, dashboard revision and row restrictions still apply; overlap never extends token lifetime or reverses dashboard revocation. Rotation and session issuance do not rewrite metadata. The token wire format is unchanged. This is restart-based bounded overlap, not hot reload, a secret-management API or multi-replica availability.

If a key is compromised, omit it from previous keys and remove it immediately: retaining it also permits tokens forged using that key during the overlap. To invalidate all sessions, replace TOKEN_SECRET and set PREVIOUS_TOKEN_SECRETS to `[]`. This affects signing only, not encrypted database credentials.

## Independent connector Compose

`compose.connectors.yaml` overlays the ordinary service definition, preserving the secrets, persistent metadata volume, read-only root filesystem and other settings from `compose.yaml`. Build/runtime require no originating BI application or source checkout.

```sh
node scripts/setup.mjs # Once; refuses to overwrite existing .env
FLASHBOARD_CONNECTOR_PROFILE=trino UPSTREAM_SCHEMAS='["default"]' \
  docker compose -f compose.yaml -f compose.connectors.yaml up --build -d
```

The supported build profiles are `base` (PostgreSQL/SQLite/DuckDB drivers) and `trino` (base plus the Trino driver). Unknown profiles fail the build. Both use hashed Python locks. The image runs as UID 1000 and sets the isolated interpreter path internally; do not point the container at a host Python environment. The API, CLI, saved dashboards and embed protocol remain the same.

`UPSTREAM_SCHEMAS` is a JSON array of schema names, default `[null]` for each database's default schema. Use `["public"]` for a PostgreSQL-specific deployment or `["default"]` for the documented Trino fixture; this setting applies to catalog discovery across the instance, so select names appropriate to all connections. The URI still carries each connection's host/catalog/database. `UPSTREAM_TIMEOUT_MS` defaults to 30000. File-based databases must be mounted at the paths used in their server-side URIs, with readable permissions for UID 1000.

For Docker without Compose, build with `docker build --target upstream --build-arg CONNECTOR_PROFILE=trino -t flashboard-connectors:trino .` and provide the ordinary service secrets, persistence and origin configuration. These commands build locally; the prebuilt deployment guide provides public image alternatives. The default Docker target remains the native image. Use the same Compose file pair and profile for subsequent service operations, and back up metadata before switching executor deployments; driver profiles do not migrate existing connection URI schemes or certify dataset compatibility automatically.

## Upgrade and rollback checklist

1. Record the running source commit/image tag, driver profile, metadata path and last successful acceptance check. Preserve the current configuration and secrets privately.
2. Schedule a maintenance window. Stop authoring/query traffic and the service for a consistent cutover. Create a verified metadata snapshot or stopped-directory copy using the procedures above; keep CONNECTION_KEY separately. Do not delete the volume.
3. Build the intended source revision and matching client/CLI archives. Run the release verifier before distributing them. With the connector overlay, keep the same Compose file pair, profile and volume/project name.
4. Inspect metadata format compatibility before startup. When a copy upgrade is required, use the offline metadata command to create a new directory, preserving the original. Do not experiment on the only copy.
5. Start one writer against the intended directory/key pair. Check health, connection test/catalog, a known query and an existing saved dashboard. Check the actual host iframe and session renewal, not only health.
6. Keep old snapshots/configuration until acceptance is complete. To roll back, stop the new writer and restore a compatible old directory/key pair with the previous code. Account for any writes after cutover; do not overwrite them silently or assume an older binary can read a newer metadata format.

Schedule a maintenance window for the single writer. Replicated and zero-downtime upgrades are unsupported. See [user acceptance](CLI_WORKFLOW.md#handoff-checklist) and [troubleshooting](TROUBLESHOOTING.md).

## Bound query load

The service now bounds global and per-identity database concurrency, queue size, queue wait and requests per minute. Supply `QUERY_*` environment variables to the service container/process and restart to apply them. Configure a stable trusted embed `quotaKey` for tenant fairness; otherwise viewers of one dashboard share a quota. See [query runtime limits](QUERY_RUNTIME.md) for defaults and operating boundaries. These are per-process controls, not a distributed scheduler.
