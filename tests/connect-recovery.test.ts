import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, createClient } from "@flash_board/client";
import { connectSource } from "../packages/cli/src/connect.js";

test("connect reports committed registration and safe resumable discovery failure", async () => {
  for (const stage of ["test", "catalog"] as const) {
    let registrations = 0;
    const cause = new ApiError(
      502,
      "DATABASE_ERROR",
      "private-driver-message",
      { reason: "permission", retryable: false },
    );
    const client = {
      async createConnection() {
        registrations++;
        return { id: "saved-id", name: "Reporting" };
      },
      async testConnection() {
        if (stage === "test") throw cause;
        return { ok: true as const };
      },
      async catalog() {
        throw cause;
      },
    } as unknown as ReturnType<typeof createClient>;
    await assert.rejects(
      connectSource(client, "Reporting", "secret://credential"),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, "CONNECTION_SETUP_INCOMPLETE");
        assert.deepEqual(error.details, {
          connectionId: "saved-id",
          saved: true,
          stage,
          cause: {
            code: "DATABASE_ERROR",
            databaseFailure: { reason: "permission", retryable: false },
          },
          resume: [
            ["connections", "test", "saved-id"],
            ["catalog", "saved-id"],
          ],
        });
        assert.ok(
          !JSON.stringify(error.toJSON()).includes("private-driver-message"),
        );
        assert.ok(
          !JSON.stringify(error.toJSON()).includes("secret://credential"),
        );
        return true;
      },
    );
    assert.equal(registrations, 1);
  }
});

test("registration failures retain their original uncertainty and never claim a saved ID", async () => {
  const failure = new ApiError(0, "NETWORK_ERROR", "Unavailable");
  const client = {
    async createConnection() {
      throw failure;
    },
  } as unknown as ReturnType<typeof createClient>;
  await assert.rejects(
    connectSource(client, "Reporting", "secret://credential"),
    (error) => error === failure,
  );
});

test("compiled CLI exposes the saved ID and resumes the actual API without duplicate registration", async () => {
  const { mkdtemp, rm, readFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join, resolve } = await import("node:path");
  const { randomBytes } = await import("node:crypto");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { createServer } = await import("../apps/server/src/index.js");
  const run = promisify(execFile);
  const dir = await mkdtemp(join(tmpdir(), "flashboard-connect-recovery-"));
  const token = randomBytes(32).toString("hex");
  const credential = "fixture://private-connection-credential";
  let failing: "test" | "catalog" | undefined;
  const permissionError = () =>
    Object.assign(new Error(credential), { code: "42501" });
  const server = await createServer(
    {
      port: 0,
      dataDir: dir,
      publicAppUrl: "http://localhost:4170",
      adminToken: token,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
    },
    {
      executor: {
        validateConnection() {},
        validateQuery() {},
        async test() {
          if (failing === "test") throw permissionError();
        },
        async catalog() {
          if (failing === "catalog") throw permissionError();
          return {
            tables: [
              {
                schema: "main",
                name: "events",
                columns: [{ name: "amount", type: "number" }],
              },
            ],
          };
        },
        async execute() {
          throw new Error("Discovery must not execute queries");
        },
      },
    },
  );
  try {
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address() as import("node:net").AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const admin = createClient({ baseUrl, token });
    const cli = (args: string[]) =>
      run(process.execPath, [resolve("packages/cli/dist/index.js"), ...args], {
        env: {
          ...process.env,
          FLASHBOARD_URL: baseUrl,
          FLASHBOARD_ADMIN_TOKEN: token,
          FLASHBOARD_TOKEN: "",
          FLASHBOARD_CONNECTION_STRING: credential,
        },
      });
    for (const stage of ["test", "catalog"] as const) {
      failing = stage;
      let details:
        | {
            connectionId: string;
            saved: boolean;
            stage: string;
            resume: string[][];
          }
        | undefined;
      try {
        await cli(["connect", "Reporting"]);
        assert.fail("Expected partial setup failure");
      } catch (error) {
        const result = error as Error & {
          code: number;
          stdout: string;
          stderr: string;
        };
        assert.equal(result.code, 1);
        assert.equal(result.stdout, "");
        assert.ok(
          !result.stderr.includes(credential) && !result.stderr.includes(token),
        );
        const output = JSON.parse(result.stderr);
        assert.equal(output.error.code, "CONNECTION_SETUP_INCOMPLETE");
        details = output.error.details;
      }
      assert.ok(details?.saved);
      assert.equal(details.stage, stage);
      assert.deepEqual(
        (await admin.listConnections()).map((c) => c.id),
        [details.connectionId],
      );
      const persisted = JSON.parse(
        await readFile(join(dir, "metadata.json"), "utf8"),
      );
      assert.equal(persisted.connections[0].id, details.connectionId);
      assert.ok(!JSON.stringify(persisted).includes(credential));
      failing = undefined;
      const tested = JSON.parse((await cli(details.resume[0])).stdout);
      assert.equal(tested.ok, true);
      const catalog = JSON.parse((await cli(details.resume[1])).stdout);
      assert.equal(catalog.tables[0].name, "events");
      assert.equal((await admin.listConnections()).length, 1);
      await admin.deleteConnection(details.connectionId);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    await rm(dir, { recursive: true, force: true });
  }
});
