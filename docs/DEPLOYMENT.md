# Single-service Node deployment

Flashboard serves its compiled frontend and API from one Node process. Requires Node 22+ and access from the server to a PostgreSQL reporting database. This document covers source deployment; no container image or public registry release is claimed.

## Build and run

```sh
npm ci
npm run build
npm run setup
npm start
```

Open http://localhost:4170. Setup creates secrets and configuration with private file permissions. Never commit .env. For an existing configuration, set STATIC_DIR=./apps/playground/dist and PUBLIC_APP_URL=http://localhost:4170 yourself; setup deliberately refuses to replace your keys.

For deployment set PUBLIC_APP_URL to the externally reachable HTTPS origin, e.g. https://analytics.example.com. Run behind your existing TLS reverse proxy, forwarding both UI and /api requests to PORT. Preserve Origin and Authorization headers. No special Vite proxy is needed. There is no automatic TLS certificate management. Avoid a subpath deployment; this build assumes the origin root.

STATIC_DIR is optional. Omit it for an API-only process serving a renderer hosted elsewhere. If set, startup fails if index.html is missing or resolves outside that directory. Static serving exposes only root, embed routes, assets, fonts and logo.svg. Hashed assets have long cache lifetimes; HTML is revalidated. API requests remain authenticated separately. HEAD is supported; unknown static paths return 404. The renderer remains frameable by design; this version does not enforce a parent-site framing allowlist.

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

## Persistence, backup and restore

The current metadata store is single-process. Do not run multiple API processes against one DATA_DIR. Keep the directory on durable storage. Source reporting tables remain in your database and are not copied into this store.

For a consistent operational backup, stop the process, copy DATA_DIR and securely back up CONNECTION_KEY with it, then restart. Protect ADMIN_TOKEN and TOKEN_SECRET separately. Restore into a stopped instance using the same CONNECTION_KEY, then restart and verify connection tests and dashboard queries. Losing the encryption key makes stored database credentials unreadable. Changing TOKEN_SECRET invalidates existing embed sessions; changing CONNECTION_KEY is not a credential migration procedure. Backup/restore commands are available below; key rotation workflows remain pending.

## Integration with a host application

Use the public origin for FLASHBOARD_IFRAME_ORIGIN and an API-reachable URL for FLASHBOARD_URL in the generated host. The host backend signs sessions after authenticating its user. The generic starter is loopback-only and has a fixed configured policy; move the signing handler into the real application's authenticated backend before public use.

## Limits

Shared admin credential, single-process file storage, no HA or built-in application login. Query timeouts and operation concurrency bounds exist, but request throttling, audit infrastructure, production secret rotation still require implementation or deployment support. The generated host now renews embed sessions automatically, with iframe remounts. Keep the service in controlled environments until these match the intended use. Container builds have not been verified in the current environment.

## Verified metadata snapshots

After building, run `npm run backup -- create /path/to/data /path/to/new-backup.json`. Restore with `npm run backup -- restore /path/to/backup.json /path/to/new-data-directory`. Both commands refuse existing destinations. Backups are private files containing encrypted connection records and dashboard metadata; the encryption key is deliberately excluded and must be backed up separately. Restored directories are private and require the original CONNECTION_KEY. Point DATA_DIR at the restored directory when starting the instance.

Snapshots use a versioned format and SHA-256 integrity check; this detects accidental damage, not malicious modification. Metadata structure and resource references are validated before restore. The API now validates metadata on startup and writes schemaVersion 1; previous unversioned metadata is accepted and upgraded on its next write. Unknown versions and inconsistent references are rejected without overwriting the source. A snapshot reads the atomically replaced metadata file, so it sees a complete committed state, but does not include writes committed afterwards. Stop the instance when making an operational cutover. Source database contents are not included.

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
