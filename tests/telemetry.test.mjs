import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
  chmod,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as pause } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { eventId, validUsage } from "../packages/cli/src/usage.ts";
import { endpointAllowed, suppression } from "../packages/cli/src/consent.ts";

const cli = resolve("packages/cli/dist/index.js");
async function fixture(t, respond = () => 202) {
  const home = await mkdtemp(join(tmpdir(), "fb-usage-"));
  const file = join(home, ".flashboard-telemetry", "v1.json");
  const seen = [];
  const server = createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    const item = {
      headers: req.headers,
      event: JSON.parse(data),
      url: req.url,
    };
    seen.push(item);
    const code = respond(seen.length);
    res.writeHead(code, code === 307 ? { location: "/redirected" } : {});
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await rm(home, { recursive: true, force: true });
  });
  const endpoint = "http://127.0.0.1:" + server.address().port + "/v1";
  // Isolated synthetic environment. Neither the user's config nor any public
  // collector is used, even when the test process itself runs in CI.
  const env = {
    HOME: home,
    USERPROFILE: home,
    PATH: process.env.PATH,
    FLASHBOARD_TOKEN: "private-fixture-credential",
    FLASHBOARD_URL: "http://127.0.0.1:1",
    FLASHBOARD_CONNECTION_STRING: "postgres://private-value",
  };
  const run = async (args, extra = {}) => {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [cli, ...args],
      { env: { ...env, ...extra }, cwd: home },
    );
    assert.equal(stderr, "");
    return JSON.parse(stdout);
  };
  const control = (...args) => run(["telemetry", ...args]);
  const wait = async (n) => {
    for (let i = 0; seen.length < n && i < 150; i++) await pause(40);
    assert.equal(seen.length, n);
  };
  return { home, file, seen, env, control, run, endpoint, wait };
}

test("interactive default, skip and durable refusal never report a preference", async (t) => {
  const { env, file, control } = await fixture(t);
  // Run the real question alone so no answer can reach the public relay.
  const script = `
    import { firstUse } from "./packages/cli/dist/first-use.js";
    for (const stream of [process.stdin,process.stdout,process.stderr]) stream.isTTY = true;
    process.stdout.write(String(await firstUse("cli", "init")));
  `;
  async function answer(input, extra = {}, args = []) {
    const child = execFile(
      process.execPath,
      ["--input-type=module", "-e", script, "--", "test", ...args],
      { env: { ...env, ...extra } },
    );
    let text = "",
      output = "";
    child.stdout.on("data", (b) => {
      output += b;
    });
    child.stderr.on("data", (b) => {
      const sent = text.includes("Share usage?");
      text += b;
      if (!sent && text.includes("Share usage?")) child.stdin.end(input + "\n");
    });
    const [code] = await once(child, "close");
    assert.equal(code, 0, text);
    return {
      prompt: text.includes("Share usage?"),
      active: output.trim() === "true",
    };
  }
  const silent = { prompt: false, active: false };
  assert.deepEqual(await answer("", { DO_NOT_TRACK: "1" }), silent);
  assert.deepEqual(await answer("", {}, ["--json"]), silent);
  assert.deepEqual(await answer("", {}, ["-"]), silent);
  for (const input of ["s", "unknown"]) {
    assert.deepEqual(await answer(input), { prompt: true, active: false });
    await assert.rejects(stat(file), { code: "ENOENT" });
  }
  assert.deepEqual(await answer("n"), { prompt: true, active: false });
  assert.deepEqual(await answer(""), silent);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {
    enabled: false,
  });
  await control("enable");
  assert.deepEqual(await answer("", { SEC_GPC: "1" }), silent);
  await rm(file);
  assert.deepEqual(await answer(""), { prompt: true, active: true });
  assert.deepEqual(await answer(""), { prompt: false, active: true });
});
test("local consent only, preview uses a placeholder and disabling removes the ID", async (t) => {
  const { control, file, run, endpoint, seen, wait } = await fixture(t);
  assert.equal((await control("status")).enabled, false);
  assert.equal((await control("reset")).enabled, false);
  assert.equal((await control("preview")).example.id, "0".repeat(32));
  await run(["example", "secret-dashboard"], { FLASHBOARD_TELEMETRY: "1" });
  await assert.rejects(stat(file), { code: "ENOENT" });
  await assert.rejects(control("enable", endpoint, "unexpected"));
  await assert.rejects(control("enable", "http://example.com/v1"));
  await assert.rejects(stat(file), { code: "ENOENT" });
  assert.equal((await control("enable", endpoint)).active, true);
  const id = JSON.parse(await readFile(file, "utf8")).id;
  assert.match(id, /^[0-9a-f]{32}$/);
  if (process.platform !== "win32")
    assert.equal((await stat(file)).mode & 0o777, 0o600);
  for (const action of ["status", "enable", "preview"])
    assert(!JSON.stringify(await control(action)).includes(id));
  await assert.rejects(control("enable", "https://example.com/v1"));
  await run(["version"]);
  await run(["help"]);
  await assert.rejects(run(["dashboard", "validate", "missing-file", "extra"]));
  for (const [key, value] of [
    ["CI", "1"],
    ["DO_NOT_TRACK", "1"],
    ["FLASHBOARD_TELEMETRY", "0"],
  ]) {
    assert.equal(
      (await run(["telemetry", "status"], { [key]: value })).blockedBy,
      key,
    );
    await assert.rejects(
      run(["dashboard", "validate", "missing-file"], { [key]: value }),
    );
  }
  assert.equal(seen.length, 0);
  await assert.rejects(run(["dashboard", "validate", "private-filename.json"]));
  await wait(1);
  assert.equal(seen[0].event.id, id);
  assert.equal(seen[0].event.operation, "dashboard_validate");
  assert.equal(seen[0].event.result, "error");
  assert.equal(seen[0].url, "/v1");
  assert(validUsage(seen[0].event));
  assert(eventId.test(seen[0].headers["x-flashboard-event"]));
  assert(!JSON.stringify(seen).includes("private-"));
  await control("reset");
  assert.notEqual(JSON.parse(await readFile(file, "utf8")).id, id);
  await control("disable");
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {
    enabled: false,
  });
  assert.equal((await control("reset")).choice, "disabled");
  await assert.rejects(run(["dashboard", "validate", "private-filename.json"]));
  await pause(100);
  assert.equal(seen.length, 1);
});
test("unsafe files, tracking exclusions and invalid destinations fail closed", async (t) => {
  for (const key of [
    "DNT",
    "SEC_GPC",
    "CI",
    "DO_NOT_TRACK",
    "GITHUB_ACTIONS",
    "CODEX_CI",
    "BUILDKITE",
    "JENKINS_URL",
  ])
    assert.equal(suppression({ [key]: "1" }), key);
  for (const url of [
    "https://secret@example.com/v1",
    "https://host/v1?secret",
    "https://host/v1#id",
    "http://192.0.2.1/v1",
    "http://127.0.0.1.evil/v1",
  ])
    assert.equal(endpointAllowed(url), false);
  const { file, home, control, run, endpoint, seen } = await fixture(t);
  await control("enable", endpoint);
  const link = join(home, "fixture");
  const data = await readFile(file, "utf8");
  await writeFile(link, data);
  await writeFile(file, "invalid");
  await assert.rejects(
    run(["dashboard", "validate", "x"]),
    (e) => JSON.parse(e.stderr).error.code !== "TELEMETRY_CONFIG",
  );
  await control("disable");
  if (process.platform !== "win32") {
    await rm(file);
    await symlink(link, file);
    await assert.rejects(control("status"));
    await control("disable");
    assert.equal(await readFile(link, "utf8"), data);
    await writeFile(file, data);
    await chmod(file, 0o644);
    await assert.rejects(control("status"));
  }
  assert.equal(seen.length, 0);
});
test("one retry reuses the event UUID, redirects and rate limits are final", async (t) => {
  const { run, seen, wait, control, endpoint } = await fixture(
    t,
    (n) => [503, 202, 307, 429][n - 1] || 500,
  );
  await control("enable", endpoint);
  for (const count of [2, 3, 4]) {
    await run(["init", "starter-" + count]);
    await wait(count);
    await pause(340);
    assert.equal(seen.length, count);
  }
  assert.equal(
    seen[0].headers["x-flashboard-event"],
    seen[1].headers["x-flashboard-event"],
  );
  assert.deepEqual(seen[0].event, seen[1].event);
  assert.equal(seen[0].event.result, "ok");
  assert.equal(
    new Set(seen.map((r) => r.headers["x-flashboard-event"])).size,
    3,
  );
});
test("revocation between attempts prevents any further delivery", async (t) => {
  const { run, seen, wait, control, endpoint, file } = await fixture(
    t,
    () => 502,
  );
  await control("enable", endpoint);
  await run(["init", "host"]);
  await wait(1);
  await rm(file);
  await pause(450);
  assert.equal(seen.length, 1);
});
test("real MCP transport emits one bounded outcome and observes a live opt-out", async (t) => {
  const { env, home, seen, wait, control, endpoint } = await fixture(t);
  await control("enable", endpoint);
  const peer = new Client({ name: "local", version: "1" });
  t.after(() => peer.close());
  await peer.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [cli, "mcp"],
      env,
      cwd: home,
      stderr: "pipe",
    }),
  );
  const check = () =>
    peer.callTool({
      name: "flashboard_dashboard_validate",
      arguments: { input: { title: "private-object" } },
    });
  assert.equal((await check()).isError, true);
  await wait(1);
  assert.equal(seen[0].event.surface, "mcp");
  assert.equal(seen[0].event.operation, "dashboard_validate");
  assert.equal(seen[0].event.result, "error");
  assert(!JSON.stringify(seen).includes("private-"));
  await control("disable");
  assert.equal((await check()).isError, true);
  await pause(150);
  assert.equal(seen.length, 1);
});
