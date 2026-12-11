import { readFile, writeFile, mkdir, rm, open } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { parseMetadata } from "../apps/server/dist/metadata.js";
import { readMetadataSnapshot } from "../apps/server/dist/metadata-snapshot.js";
const hash = (content) => createHash("sha256").update(content).digest("hex");
async function persist(path, content) {
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(content);
    await file.sync();
  } finally {
    await file.close();
  }
}
async function main() {
  const [command, source, target] = process.argv.slice(2);
  if (
    process.argv.length !== 5 ||
    !["create", "restore"].includes(command) ||
    !source ||
    !target
  )
    throw Object.assign(new Error("Invalid backup command arguments"), {
      code: "INVALID_USAGE",
    });
  if (command === "create") {
    const state = await readMetadataSnapshot(resolve(source));
    const content = JSON.stringify(state);
    await persist(
      resolve(target),
      JSON.stringify({
        format: "flashboard-backup",
        version: 1,
        createdAt: new Date().toISOString(),
        sha256: hash(content),
        metadata: content,
      }) + "\n",
    );
    return {
      created: true,
      file: resolve(target),
      schemaVersion: state.schemaVersion,
      counts: {
        connections: state.connections.length,
        datasets: state.datasets.length,
        dashboards: state.dashboards.length,
      },
      keyIncluded: false,
    };
  }
  const backup = JSON.parse(await readFile(resolve(source), "utf8"));
  if (
    backup.format !== "flashboard-backup" ||
    backup.version !== 1 ||
    typeof backup.metadata !== "string" ||
    hash(backup.metadata) !== backup.sha256
  )
    throw new Error("Backup format or checksum is invalid");
  const state = parseMetadata(JSON.parse(backup.metadata));
  const directory = resolve(target);
  await mkdir(directory, { mode: 0o700 });
  try {
    await persist(join(directory, "metadata.json"), JSON.stringify(state));
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    restored: true,
    directory,
    schemaVersion: state.schemaVersion,
    requiresOriginalConnectionKey: true,
  };
}
main()
  .then((r) => console.log(JSON.stringify(r)))
  .catch((error) => {
    const code =
      error.code === "EEXIST"
        ? "TARGET_EXISTS"
        : error.code === "INVALID_USAGE"
          ? "INVALID_USAGE"
          : "BACKUP_FAILED";
    console.error(
      JSON.stringify({
        error: {
          code,
          message:
            code === "INVALID_USAGE"
              ? "Usage: backup.mjs create DATA_DIR NEW_BACKUP_FILE | restore BACKUP_FILE NEW_DATA_DIR. Exactly three arguments are required; no flags are supported."
              : code === "TARGET_EXISTS"
                ? "Destination exists; nothing was overwritten."
                : "Backup or restore failed. Check source integrity, format, paths and permissions. Build the project before using this command.",
        },
      }),
    );
    process.exitCode = 1;
  });
