import {
  openSync,
  writeFileSync,
  fsyncSync,
  closeSync,
  unlinkSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { hostname } from "node:os";
import { randomUUID } from "node:crypto";

// Exclusive creation fails closed after a crash. Never infer that a lease is
// abandoned from its age or PID: containers, PID reuse and pauses make that unsafe.
export function acquireDirectoryLease(directory: string): () => void {
  const file = join(directory, ".writer-lock");
  let fd: number;
  try {
    fd = openSync(file, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error(
        "DATA_DIR is locked. Stop every writer before inspecting and removing .writer-lock after an unclean shutdown.",
      );
    throw new Error(
      "Cannot acquire DATA_DIR writer lock. Check directory permissions.",
    );
  }
  const contents = JSON.stringify({
    version: 1,
    owner: randomUUID(),
    pid: process.pid,
    host: hostname(),
    startedAt: new Date().toISOString(),
  });
  try {
    writeFileSync(fd, contents);
    fsyncSync(fd);
  } catch {
    // Leave the lock in place if initialization fails; an operator must inspect it.
    throw new Error("Cannot initialize DATA_DIR writer lock.");
  } finally {
    closeSync(fd);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      // Do not remove a replacement lock created by an operator or another process.
      if (readFileSync(file, "utf8") === contents) unlinkSync(file);
    } catch {
      // Failure leaves a stale lock and denies the next start, never permits two writers.
    }
  };
}
