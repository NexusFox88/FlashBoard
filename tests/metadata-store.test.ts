import assert from "node:assert/strict";
import test from "node:test";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openMetadataStore } from "../apps/server/src/metadata-store.js";
import { ApiError } from "../apps/server/src/errors.js";

function code(expected: string) {
  return (error: unknown) =>
    error instanceof ApiError &&
    error.status === 503 &&
    error.code === expected &&
    !error.message.includes("private-path");
}

test("pre-rename failure preserves disk and memory, cleans temp and permits retry", async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), "flashboard-store-"));
  let rejectRename = false;
  const store = await openMetadataStore(dir, {
    ...fs,
    rename: async (...args) => {
      if (rejectRename) throw new Error("private-path storage failure");
      return fs.rename(...args);
    },
  });
  try {
    await store.mutate((s) => {
      s.connections.push({
        id: "one",
        name: "First",
        secret: Buffer.alloc(40).toString("base64"),
      });
    });
    const before = await fs.readFile(join(dir, "metadata.json"), "utf8");
    rejectRename = true;
    await assert.rejects(
      store.mutate((s) => {
        s.connections[0].name = "Lost";
      }),
      code("METADATA_WRITE_FAILED"),
    );
    assert.equal(store.state.connections[0].name, "First");
    assert.equal(await fs.readFile(join(dir, "metadata.json"), "utf8"), before);
    assert.deepEqual((await fs.readdir(dir)).sort(), [
      ".writer-lock",
      "metadata.json",
    ]);
    rejectRename = false;
    await store.mutate((s) => {
      s.connections[0].name = "Retried";
    });
    assert.equal(store.state.connections[0].name, "Retried");
  } finally {
    store.close();
    await new Promise((resolve) => setImmediate(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("post-rename sync failure keeps visible state and rejects queued writes without calling them", async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), "flashboard-store-"));
  const store = await openMetadataStore(dir, {
    ...fs,
    open: async (...args) => {
      const handle = await fs.open(...args);
      if (args[0] === dir)
        handle.sync = async () => {
          throw new Error("private-path directory sync unavailable");
        };
      return handle;
    },
  });
  try {
    let called = false;
    const first = store.mutate((s) => {
      s.connections.push({
        id: "one",
        name: "Visible",
        secret: Buffer.alloc(40).toString("base64"),
      });
    });
    const queued = store.mutate((s) => {
      called = true;
      s.connections = [];
    });
    await Promise.all([
      assert.rejects(first, code("METADATA_COMMIT_UNCERTAIN")),
      assert.rejects(queued, code("METADATA_UNAVAILABLE")),
    ]);
    assert.equal(called, false);
    assert.equal(store.state.connections[0].name, "Visible");
    assert.deepEqual(
      JSON.parse(await fs.readFile(join(dir, "metadata.json"), "utf8")),
      store.state,
    );
    await assert.rejects(openMetadataStore(dir), /locked/);
  } finally {
    store.close();
    await new Promise((resolve) => setImmediate(resolve));
  }
  try {
    const restarted = await openMetadataStore(dir);
    assert.equal(restarted.state.connections[0].name, "Visible");
    await restarted.mutate((s) => {
      s.connections[0].name = "Recovered";
    });
    restarted.close();
    await new Promise((resolve) => setImmediate(resolve));
    await assert.rejects(
      restarted.mutate(() => {}),
      code("METADATA_UNAVAILABLE"),
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
