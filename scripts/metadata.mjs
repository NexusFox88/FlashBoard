// Offline, exclusive source inspection or copy upgrade. No credentials/keys in output.
import { readFile, mkdir, open, rm } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { createHash } from "node:crypto";
import {
  CURRENT_METADATA_VERSION,
  metadataVersion,
  parseMetadata,
} from "../apps/server/dist/metadata.js";
import { acquireDirectoryLease } from "../apps/server/dist/directory-lease.js";
import { decryptCredential } from "../apps/server/dist/credential-crypto.js";
import { readMetadataBytes } from "../apps/server/dist/metadata-snapshot.js";
import { openSQLiteMetadataStore } from "../apps/server/dist/sqlite-metadata-store.js";
class MaintenanceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
async function syncDirectory(path) {
  const handle = await open(path, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
async function main() {
  const [command, sourceArg, targetOrFlag, ...extra] = process.argv.slice(2);
  if (
    !sourceArg ||
    extra.length ||
    !["inspect", "upgrade", "migrate-sqlite"].includes(command) ||
    (command === "inspect" &&
      targetOrFlag !== undefined &&
      targetOrFlag !== "--verify-key") ||
    (command !== "inspect" && (!targetOrFlag || targetOrFlag.startsWith("--")))
  )
    throw new MaintenanceError(
      "INVALID_ARGUMENTS",
      "Usage: npm run metadata -- inspect STOPPED_DATA_DIR [--verify-key] | upgrade STOPPED_DATA_DIR NEW_DATA_DIR | migrate-sqlite STOPPED_DATA_DIR NEW_DATA_DIR. Verification/migration requires CONNECTION_KEY in the environment.",
    );
  const verify = command !== "inspect" || targetOrFlag === "--verify-key";
  let key;
  if (verify) {
    const value = process.env.CONNECTION_KEY ?? "";
    key = Buffer.from(value, "base64");
    if (key.length !== 32 || key.toString("base64") !== value)
      throw new MaintenanceError(
        "INVALID_KEY",
        "CONNECTION_KEY must be canonical base64 encoding of 32 bytes, supplied through the environment.",
      );
  }
  const source = resolve(sourceArg);
  let releaseSource;
  try {
    releaseSource = acquireDirectoryLease(source);
  } catch {
    throw new MaintenanceError(
      "SOURCE_UNAVAILABLE",
      "Stop every writer and inspect source directory locks and permissions before maintenance.",
    );
  }
  let releaseTarget, target;
  let created = false;
  try {
    let bytes, raw, state, version;
    try {
      bytes = await readMetadataBytes(source);
      raw = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new MaintenanceError(
        "INVALID_METADATA",
        "Cannot read valid metadata JSON. No destination was created.",
      );
    }
    try {
      version = metadataVersion(raw);
    } catch {
      throw new MaintenanceError(
        "UNSUPPORTED_METADATA",
        "Metadata envelope or version is unsupported. Use a compatible server or a verified backup; no destination was created.",
      );
    }
    try {
      state = parseMetadata(raw);
    } catch {
      throw new MaintenanceError(
        "INVALID_METADATA",
        "Metadata structure or references are invalid. No destination was created.",
      );
    }
    if (verify) {
      try {
        for (const connection of state.connections)
          decryptCredential(connection.secret, key);
      } catch {
        throw new MaintenanceError(
          "CREDENTIAL_VERIFICATION_FAILED",
          "A credential could not be authenticated. Check the key and source integrity; no destination was created.",
        );
      }
    }
    const report = {
      sourceVersion: version,
      targetVersion: CURRENT_METADATA_VERSION,
      formatChangeRequired: version !== CURRENT_METADATA_VERSION,
      sourceSha256: createHash("sha256").update(bytes).digest("hex"),
      counts: {
        connections: state.connections.length,
        datasets: state.datasets.length,
        dashboards: state.dashboards.length,
      },
      credentialsVerified: verify,
      sourceUnchanged: true,
    };
    if (command === "inspect") return { inspected: true, ...report };
    target = resolve(targetOrFlag);
    try {
      await mkdir(target, { mode: 0o700 });
      created = true;
    } catch (error) {
      if (error.code === "EEXIST")
        throw new MaintenanceError(
          "TARGET_EXISTS",
          "Destination exists; nothing was overwritten. Choose a new directory.",
        );
      throw error;
    }
    if (command === "migrate-sqlite") {
      const store = await openSQLiteMetadataStore(target, state);
      store.close();
      await syncDirectory(target);
      await syncDirectory(dirname(target));
      return {
        migratedCopyCreated: true,
        backend: "sqlite",
        ...report,
        requiresOriginalConnectionKey: true,
        dashboardRevisionsPreserved: true,
      };
    }
    releaseTarget = acquireDirectoryLease(target);
    const file = await open(join(target, "metadata.json"), "wx", 0o600);
    try {
      await file.writeFile(JSON.stringify(state));
      await file.sync();
    } finally {
      await file.close();
    }
    await syncDirectory(target);
    await syncDirectory(dirname(target));
    return {
      upgradedCopyCreated: true,
      ...report,
      requiresOriginalConnectionKey: true,
      dashboardRevisionsPreserved: true,
    };
  } catch (error) {
    // Never remove a directory that another process acquired first.
    if (created && releaseTarget)
      await rm(target, { recursive: true, force: true }).catch(() => {});
    throw error;
  } finally {
    releaseTarget?.();
    releaseSource();
  }
}
main()
  .then((result) => console.log(JSON.stringify(result)))
  .catch((error) => {
    console.error(
      JSON.stringify({
        error: {
          code:
            error instanceof MaintenanceError
              ? error.code
              : "MAINTENANCE_FAILED",
          message:
            error instanceof MaintenanceError
              ? error.message
              : "Unable to complete metadata maintenance. Source is unchanged; inspect storage and any incomplete destination before retrying.",
        },
      }),
    );
    process.exitCode = 1;
  });
