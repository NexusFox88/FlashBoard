import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { resolve } from "node:path";
export const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
export async function stat(path: string) {
  try {
    return await lstat(path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}
export async function checkProjectPath(
  path: string,
  stop: (code: string, message: string) => never,
) {
  let current = resolve(path);
  while (true) {
    if ((await stat(current))?.isSymbolicLink())
      stop(
        "UNSAFE_PATH",
        "Choose a real directory. Linked paths cannot be changed.",
      );
    const parent = resolve(current, "..");
    if (parent === current) return;
    current = parent;
  }
}
