import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseMetadata } from "./metadata.js";
import {
  metadataFileExists,
  readSQLiteMetadata,
} from "./sqlite-metadata-store.js";

/** Portable logical snapshot used by backup, rotation and offline migration. */
export async function readMetadataBytes(directory: string): Promise<Buffer> {
  const sqlite = resolve(directory, "metadata.sqlite");
  if (await metadataFileExists(sqlite)) {
    if (await metadataFileExists(resolve(directory, "metadata.json")))
      throw new Error(
        "Ambiguous metadata directory; choose one storage source",
      );
    return Buffer.from(JSON.stringify(readSQLiteMetadata(sqlite)));
  }
  return readFile(resolve(directory, "metadata.json"));
}

export async function readMetadataSnapshot(directory: string) {
  return parseMetadata(
    JSON.parse((await readMetadataBytes(directory)).toString("utf8")),
  );
}
