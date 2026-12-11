// Offline copy migration. Never modifies source metadata or writes keys/plaintext.
import { mkdir, readFile, open, rm } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { parseMetadata } from "../apps/server/dist/metadata.js";
import { readMetadataSnapshot } from "../apps/server/dist/metadata-snapshot.js";
import { acquireDirectoryLease } from "../apps/server/dist/directory-lease.js";
import {
  encryptCredential,
  decryptCredential,
} from "../apps/server/dist/credential-crypto.js";
class RotationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
function key(name) {
  const value = process.env[name] ?? "";
  const bytes = Buffer.from(value, "base64");
  if (bytes.length !== 32 || bytes.toString("base64") !== value)
    throw new RotationError(
      "INVALID_KEY",
      "CONNECTION_KEY and NEW_CONNECTION_KEY must each be canonical base64 encoding of 32 bytes, supplied through the environment.",
    );
  return bytes;
}
async function syncDirectory(directory) {
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
async function main() {
  const [sourceArg, targetArg, ...extra] = process.argv.slice(2);
  if (!sourceArg || !targetArg || extra.length)
    throw new RotationError(
      "INVALID_ARGUMENTS",
      "Usage: npm run rotate:key -- STOPPED_DATA_DIR NEW_DATA_DIR. Supply both keys through the environment, never command arguments.",
    );
  const oldKey = key("CONNECTION_KEY"),
    newKey = key("NEW_CONNECTION_KEY");
  if (oldKey.equals(newKey))
    throw new RotationError(
      "UNCHANGED_KEY",
      "The new key must differ from the current key.",
    );
  const source = resolve(sourceArg),
    target = resolve(targetArg);
  let releaseSource;
  try {
    releaseSource = acquireDirectoryLease(source);
  } catch {
    throw new RotationError(
      "SOURCE_UNAVAILABLE",
      "Cannot acquire source directory ownership. Stop every server/writer and inspect locks and permissions before rotating.",
    );
  }
  let releaseTarget;
  let created = false;
  try {
    let state;
    try {
      state = await readMetadataSnapshot(source);
    } catch {
      throw new RotationError(
        "INVALID_METADATA",
        "Cannot read valid source metadata. Restore a verified backup if necessary.",
      );
    }
    try {
      state.connections = state.connections.map((connection) => ({
        ...connection,
        secret: encryptCredential(
          decryptCredential(connection.secret, oldKey),
          newKey,
        ),
      }));
    } catch {
      throw new RotationError(
        "CREDENTIAL_DECRYPTION_FAILED",
        "A connection credential could not be authenticated. Verify the old key and source integrity. No destination was created.",
      );
    }
    try {
      await mkdir(target, { mode: 0o700 });
      created = true;
    } catch (error) {
      if (error.code === "EEXIST")
        throw new RotationError(
          "TARGET_EXISTS",
          "Destination exists; nothing was overwritten. Choose a new directory.",
        );
      throw error;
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
      rotated: true,
      connections: state.connections.length,
      schemaVersion: state.schemaVersion,
      sourceUnchanged: true,
      requiresNewConnectionKey: true,
      embedSigningKeyChanged: false,
    };
  } catch (error) {
    // If another process acquired the new directory first, leave it untouched.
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
    const known = error instanceof RotationError;
    console.error(
      JSON.stringify({
        error: {
          code: known ? error.code : "ROTATION_FAILED",
          message: known
            ? error.message
            : "Unable to write the rotated directory. Source metadata is unchanged. Inspect storage and any incomplete destination before retrying.",
        },
      }),
    );
    process.exitCode = 1;
  });
