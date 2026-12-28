# Transactional metadata storage

Plan two recoveries separately. Restoring FlashBoard metadata brings back saved definitions and connection records. Recovering the rows those definitions query belongs to your warehouse backup. Test a restored connection and one scoped viewer query before directing users to the recovered service.

## Reuse and scope

The SQLite backend reuses the existing MIT-licensed `better-sqlite3` dependency (13.2.0 in the lockfile) and SQLite's transactions, rollback and WAL recovery. No third-party source was copied or relicensed. See [better-sqlite3](https://github.com/WiseLibs/better-sqlite3), its packaged LICENSE, and [SQLite transaction semantics](https://www.sqlite.org/lang_transaction.html).

State remains a validated metadata envelope inside one transactionally updated SQLite row. The store uses `BEGIN IMMEDIATE`, full synchronous commits, a storage migration version separate from the envelope version, and fresh detached read snapshots. Unknown storage versions fail closed. Callback validation and failed database writes roll back without exposing native errors. Future normalized asset, revision and audit tables remain P0 work.

The service still holds the exclusive directory lease. This is not multi-instance/HA support. Multiple processes, distributed quotas and HTTP read/write race semantics must be audited before removing that restriction. Do not put the database on a shared network filesystem or manually copy a live SQLite file without its WAL.

## Select a backend

`METADATA_BACKEND=sqlite` starts a new private SQLite store in a fresh `DATA_DIR`. `metadata.sqlite` is created with mode 0600; new directories are 0700. Existing directory access permissions remain the operator's responsibility.

`METADATA_BACKEND=auto` is the transitional default. It recognizes an existing SQLite store; otherwise it retains the JSON backend for compatibility. `METADATA_BACKEND=json` explicitly selects legacy JSON. A directory containing both formats is rejected, and JSON mode cannot silently open a SQLite directory as an empty installation. SQLite mode requires a new directory when JSON metadata exists.

## Migrate an existing installation

Build the checkout first. Stop the source service, retain its connection encryption key securely, and choose a new destination directory:

```bash
npm run metadata -- inspect /path/to/stopped-data --verify-key
npm run metadata -- migrate-sqlite /path/to/stopped-data /path/to/new-sqlite-data
```

Both commands use `CONNECTION_KEY` from the environment, never from command arguments. Migration authenticates saved credentials, preserves resource IDs/dashboard revisions, and leaves the source untouched. It refuses an existing destination. If initialization or durability confirmation fails, inspect any incomplete destination and use another new directory; it is not reported as a successful migration.

Switch `DATA_DIR` to the new directory and retain the original key. Use `auto` or `sqlite`. Before accepting new writes, rollback can switch back to the original source/key pair. After accepting writes, the old source is stale and cannot be treated as a current backup.

## Backup, restore and rotation

Stop the writer and load the original `CONNECTION_KEY` into the maintenance environment before restoration. [Follow the recovery checklist](DEPLOYMENT.md#restore-into-a-separate-directory) for session rotation, new grants and two-tenant verification.

```bash
npm run backup -- create /path/to/sqlite-data /path/to/new-backup.json
npm run backup -- restore /path/to/backup.json /path/to/new-restored-data
npm run rotate:key -- /path/to/stopped-sqlite-data /path/to/new-rotated-data
```

Backup reads a consistent logical SQLite snapshot including committed WAL state. The existing checksummed portable backup format remains unchanged and contains encrypted connection records, not their encryption key. Keep it private. Restore writes JSON to a new directory; to use SQLite, migrate that restored directory before starting with explicit SQLite mode. Key rotation also produces a new JSON directory and requires `CONNECTION_KEY` plus `NEW_CONNECTION_KEY`; migrate the result with the new key if SQLite is desired. Offline inspection, upgrade and rotation require exclusive directory ownership.

In 0.8.1, `backup restore` revokes service credentials and drops saved embed sessions in the destination. Migrating that restored directory to SQLite preserves the cleanup. A migration on its own preserves access records. Follow the [recovery checks](DEPLOYMENT.md#restore-into-a-separate-directory) before you reconnect the host.

## Verification

`tests/sqlite-metadata-store.test.ts` covers rollback, database write failure and error redaction, restart, unsupported storage versions, source-preserving migration with credential authentication, live logical backup and restore, key rotation, backend mismatch rejection, and HTTP persistence with encrypted credentials. Legacy store and maintenance tests continue to run. These tests do not certify service HA or the rest of the analytics development plan.
