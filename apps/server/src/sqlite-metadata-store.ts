import Database from "better-sqlite3";
import { chmod, mkdir, open, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { acquireDirectoryLease } from "./directory-lease.js";
import {
  CURRENT_METADATA_VERSION,
  parseMetadata,
  type State,
} from "./metadata.js";
import { ApiError } from "./errors.js";

// Storage migration version is separate from the public metadata envelope version.
const STORAGE_VERSION = 1;
const APPLICATION_ID = 0x46424d44;

export async function metadataFileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function verifyFormat(db: Database.Database) {
  if (
    db.pragma("application_id", { simple: true }) !== APPLICATION_ID ||
    db.pragma("user_version", { simple: true }) !== STORAGE_VERSION
  )
    throw new Error("Unsupported metadata storage format");
}

function readState(db: Database.Database): State {
  const row = db
    .prepare("SELECT payload FROM metadata_state WHERE id = 1")
    .get() as { payload: string } | undefined;
  if (!row) throw new Error("Missing metadata state");
  return parseMetadata(JSON.parse(row.payload));
}

/** Read a transactionally consistent snapshot, including committed WAL contents. */
export function readSQLiteMetadata(file: string): State {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    verifyFormat(db);
    return readState(db);
  } finally {
    db.close();
  }
}

/** SQLite owns atomic commit/rollback. The lease remains until HTTP multi-process
 * invariants are audited; this storage upgrade is not a claim of service HA. */
export async function openSQLiteMetadataStore(
  directory: string,
  initial?: State,
) {
  const dir = resolve(directory);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const release = acquireDirectoryLease(dir);
  let db: Database.Database | undefined;
  try {
    if (await metadataFileExists(resolve(dir, "metadata.json")))
      throw new Error(
        "Copy JSON metadata to a new SQLite directory before switching storage",
      );
    const file = resolve(dir, "metadata.sqlite");
    const existing = await metadataFileExists(file);
    if (existing && initial) throw new Error("Destination already exists");
    if (!existing) {
      // Create private before SQLite opens it; never rely on the process umask.
      const handle = await open(file, "wx", 0o600);
      await handle.close();
    }
    await chmod(file, 0o600);
    db = new Database(file, { timeout: 1000 });
    if (existing) verifyFormat(db);
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = FULL");
    if (!existing) {
      const seed = parseMetadata(
        initial ?? {
          schemaVersion: CURRENT_METADATA_VERSION,
          connections: [],
          datasets: [],
          dashboards: [],
        },
      );
      db.transaction(() => {
        db!.exec(
          "CREATE TABLE metadata_state (id INTEGER PRIMARY KEY CHECK(id = 1), revision INTEGER NOT NULL CHECK(revision >= 0), payload TEXT NOT NULL CHECK(json_valid(payload)))",
        );
        db!
          .prepare("INSERT INTO metadata_state VALUES (1, 0, ?)")
          .run(JSON.stringify(seed));
        db!.pragma(`application_id = ${APPLICATION_ID}`);
        db!.pragma(`user_version = ${STORAGE_VERSION}`);
      }).immediate();
    }
    readState(db);
    const database = db;
    let closed = false;
    function available() {
      if (closed)
        throw new ApiError(
          503,
          "METADATA_UNAVAILABLE",
          "Metadata store is closed",
        );
    }
    return {
      get state() {
        available();
        try {
          return readState(database);
        } catch {
          throw new ApiError(
            503,
            "METADATA_UNAVAILABLE",
            "Cannot read metadata; inspect storage and restore a verified backup if needed",
          );
        }
      },
      async mutate<T>(update: (next: State) => T): Promise<T> {
        available();
        let callbackError: unknown;
        try {
          return database
            .transaction(() => {
              const next = readState(database);
              let result: T;
              try {
                result = update(next);
                if (
                  result &&
                  typeof (result as { then?: unknown }).then === "function"
                )
                  throw new Error("Metadata mutations must be synchronous");
                parseMetadata(next);
              } catch (error) {
                callbackError = error;
                throw error;
              }
              database
                .prepare(
                  "UPDATE metadata_state SET payload = ?, revision = revision + 1 WHERE id = 1",
                )
                .run(JSON.stringify(next));
              return result;
            })
            .immediate();
        } catch (error) {
          if (callbackError !== undefined) throw callbackError;
          throw new ApiError(
            503,
            "METADATA_WRITE_FAILED",
            "Metadata transaction failed. Inspect storage and read the resource before retrying.",
          );
        }
      },
      close() {
        if (closed) return;
        closed = true;
        try {
          database.close();
        } finally {
          release();
        }
      },
    };
  } catch {
    try {
      db?.close();
    } finally {
      release();
    }
    throw new Error(
      "Cannot open SQLite metadata. Check format, permissions and source migration; no existing metadata was overwritten.",
    );
  }
}
