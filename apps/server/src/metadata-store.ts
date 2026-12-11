import * as fs from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  CURRENT_METADATA_VERSION,
  parseMetadata,
  type State,
} from "./metadata.js";
import { acquireDirectoryLease } from "./directory-lease.js";
import { ApiError } from "./errors.js";
import {
  metadataFileExists,
  openSQLiteMetadataStore,
} from "./sqlite-metadata-store.js";

export async function openConfiguredMetadataStore(
  directory: string,
  backend: "auto" | "json" | "sqlite",
) {
  const sqlite = await metadataFileExists(
    resolve(directory, "metadata.sqlite"),
  );
  if (backend === "sqlite" || (backend === "auto" && sqlite))
    return openSQLiteMetadataStore(directory);
  return openMetadataStore(directory);
}

// IO injection is internal to the store for fault tests, never an HTTP option.
export async function openMetadataStore(
  directory: string,
  io: Pick<typeof fs, "open" | "rename" | "rm"> = fs,
) {
  const dir = resolve(directory);
  const file = resolve(dir, "metadata.json");
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const release = acquireDirectoryLease(dir);
  try {
    if (await metadataFileExists(resolve(dir, "metadata.sqlite")))
      throw new Error(
        "SQLite metadata exists; use auto/sqlite storage or restore to a new directory",
      );
  } catch (error) {
    release();
    throw error;
  }
  let state: State = {
    schemaVersion: CURRENT_METADATA_VERSION,
    connections: [],
    datasets: [],
    dashboards: [],
  };
  try {
    state = parseMetadata(JSON.parse(await fs.readFile(file, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      release();
      throw new Error(
        "Cannot load metadata. Check file permissions and restore a verified backup if corrupted.",
      );
    }
  }
  let pending: Promise<void> = Promise.resolve();
  let closed = false;
  let uncertain = false;
  async function mutate<T>(update: (next: State) => T): Promise<T> {
    let result!: T;
    const operation = pending.then(async () => {
      if (closed || uncertain)
        throw new ApiError(
          503,
          "METADATA_UNAVAILABLE",
          "Metadata writes are disabled. Stop the service and inspect storage before restarting.",
        );
      const next = structuredClone(state);
      // Validation errors from callers are preserved and do not poison the store.
      result = update(next);
      // Keep JSON compatibility writes subject to the same integrity checks as SQLite.
      parseMetadata(next);
      const temp = file + "." + randomUUID() + ".tmp";
      let replaced = false;
      try {
        const handle = await io.open(temp, "wx", 0o600);
        try {
          await handle.writeFile(JSON.stringify(next));
          await handle.sync();
        } finally {
          await handle.close();
        }
        await io.rename(temp, file);
        replaced = true;
        // Rename is the visibility boundary, even if durability confirmation fails.
        state = next;
        const handleDir = await io.open(dir, "r");
        try {
          await handleDir.sync();
        } finally {
          await handleDir.close();
        }
      } catch {
        if (replaced) uncertain = true;
        throw new ApiError(
          503,
          replaced ? "METADATA_COMMIT_UNCERTAIN" : "METADATA_WRITE_FAILED",
          replaced
            ? "Metadata was replaced but durability could not be confirmed. Writes are disabled; stop the service and inspect storage before restarting. Read back the resource before retrying."
            : "Metadata could not be saved. Check storage availability and permissions before retrying.",
        );
      } finally {
        // Best effort: abandoned temporary files never become startup state.
        if (!replaced) await io.rm(temp, { force: true }).catch(() => {});
      }
    });
    pending = operation.catch(() => {});
    await operation;
    return result;
  }
  return {
    get state() {
      return state;
    },
    mutate,
    close() {
      if (closed) return;
      closed = true;
      // Retain ownership until any already-started write finishes.
      void pending.then(release);
    },
  };
}
