import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  cp,
  rm,
  symlink,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

test(
  "Skill preview uses the installed host in memory, scopes the session and never copies credentials",
  { timeout: 15000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "flashboard-preview-"));
    const token = randomBytes(32).toString("hex");
    const policy = [{ field: "tenant_id", op: "eq", value: "sample-tenant" }];
    let request,
      host,
      log = "";
    const api = createServer(async (req, res) => {
      let data = "";
      for await (const chunk of req) data += chunk;
      request = {
        authorized: req.headers.authorization === "Bearer " + token,
        path: req.url,
        body: JSON.parse(data),
      };
      res.end(
        JSON.stringify({
          url: origin + "/embed/sample",
          expiresAt: Date.now() + 50000,
        }),
      );
    });
    const reserve = createServer();
    const listen = async (server) => {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      return server.address().port;
    };
    const origin = "http://127.0.0.1:" + (await listen(api));
    const port = await listen(reserve);
    reserve.close();
    const preview = "http://127.0.0.1:" + port;
    const args = [
      resolve("skills/flashboard/scripts/configure-host.mjs"),
      "host",
      "dashboard-test",
      "policy.json",
    ];
    const options = {
      cwd: dir,
      env: { PATH: process.env.PATH, FLASHBOARD_PREVIEW_PORT: String(port) },
    };
    try {
      await mkdir(join(dir, "node_modules/@flash_board"), { recursive: true });
      await symlink(
        resolve("packages/cli"),
        join(dir, "node_modules/@flash_board/cli"),
        "dir",
      );
      await cp(resolve("packages/cli/templates"), join(dir, "host"), {
        recursive: true,
      });
      await mkdir(join(dir, "analytics-service"));
      await writeFile(
        join(dir, "analytics-service/.env"),
        "ADMIN_TOKEN=" +
          randomBytes(32).toString("hex") +
          "\nPUBLIC_APP_URL=" +
          origin +
          "\n",
        { mode: 0o600 },
      );
      await writeFile(join(dir, "policy.json"), JSON.stringify(policy));
      host = spawn(process.execPath, args, {
        ...options,
        env: { ...options.env, FLASHBOARD_TOKEN: token },
      });
      for (const stream of [host.stdout, host.stderr])
        stream.on("data", (chunk) => {
          log += chunk;
        });
      await Promise.race([
        once(host.stdout, "data"),
        once(host, "exit").then(() => {
          if (!log) throw Error("Missing preview output");
        }),
      ]);
      const res = await fetch(preview + "/api/session", {
        method: "POST",
        headers: { Origin: preview },
      });
      assert.equal(res.status, 200);
      assert.equal((log + (await res.text())).includes(token), false);
      assert.equal(request.authorized, true);
      assert.equal(request.path, "/api/dashboards/dashboard-test/embed");
      assert.deepEqual(request.body.rowFilters, policy);
      await assert.rejects(stat(join(dir, "host/.env")), { code: "ENOENT" });
      const reject = (code, env = {}) => {
        const result = spawnSync(process.execPath, args, {
          ...options,
          env: { ...options.env, ...env },
          encoding: "utf8",
        });
        assert.equal(result.status, 1);
        assert.equal((result.stderr + result.stdout).includes(token), false);
        assert.equal(JSON.parse(result.stderr).error.code, code);
      };
      reject("HOST_CONFIG_ERROR", { FLASHBOARD_URL: "https://unused.invalid" });
      await writeFile(join(dir, "host/server.mjs"), "throw Error()");
      reject("HOST_CONFIG_ERROR");
      await writeFile(join(dir, "host/.env"), "preserve");
      reject("CONFIG_EXISTS");
      assert.equal(await readFile(join(dir, "host/.env"), "utf8"), "preserve");
    } finally {
      if (host && host.exitCode === null) host.kill();
      api.closeAllConnections();
      api.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
