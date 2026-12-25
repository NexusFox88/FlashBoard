#!/usr/bin/env node
import { readFile, lstat } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { privateConfig } from "./private-config.mjs";

try {
  const [target, dashboardId, policyFile, ...extra] = process.argv.slice(2);
  if (!target || !dashboardId || !policyFile || extra.length) throw Error();
  const existing = await lstat(resolve(target, ".env")).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (existing) throw Object.assign(Error(), { code: "EEXIST" });
  const lookup = createRequire(resolve("package.json"));
  const roots = lookup.resolve.paths("@flash_board/cli") ?? [];
  let template;
  for (const base of roots) {
    const dir = resolve(base, "@flash_board/cli/templates");
    try {
      await lstat(join(dir, "server.mjs"));
      template = dir;
      break;
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  if (!template) throw Error();
  // Serve only the trusted installed implementation. Never run a project-supplied host with the token.
  for (const name of [
    "server.mjs",
    "config.mjs",
    "session.mjs",
    "embed-events.mjs",
    "index.html",
  ]) {
    if (
      !(await readFile(join(template, name))).equals(
        await readFile(resolve(target, name)),
      )
    )
      throw Error();
  }
  const policy = JSON.parse(await readFile(resolve(policyFile), "utf8"));
  if (!Array.isArray(policy)) throw Error();
  const env = await privateConfig();
  const api = new URL(env.FLASHBOARD_URL);
  if (
    api.protocol !== "https:" &&
    !(
      api.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname)
    )
  )
    throw Error();
  // Match CLI precedence. A scoped author must never silently become the instance admin.
  const token =
    env.FLASHBOARD_TOKEN ?? env.FLASHBOARD_ADMIN_TOKEN ?? env.ADMIN_TOKEN;
  if (!token) throw Error();
  const port = env.FLASHBOARD_PREVIEW_PORT ?? "4175";
  if (!/^\d+$/.test(port)) throw Error();
  Object.assign(process.env, {
    FLASHBOARD_URL: env.FLASHBOARD_URL,
    FLASHBOARD_IFRAME_ORIGIN: api.origin,
    FLASHBOARD_ADMIN_TOKEN: token,
    FLASHBOARD_DASHBOARD_ID: dashboardId,
    FLASHBOARD_ROW_FILTERS: JSON.stringify(policy),
    HOST_ORIGIN: "http://127.0.0.1:" + port,
    PORT: port,
    SESSION_TTL_SECONDS: env.FLASHBOARD_PREVIEW_TTL ?? "900",
  });
  delete process.env.FLASHBOARD_VIEWER_PERMISSIONS;
  delete process.env.FLASHBOARD_IDENTITY;
  if (env.FLASHBOARD_PREVIEW_IDENTITY)
    process.env.FLASHBOARD_IDENTITY = env.FLASHBOARD_PREVIEW_IDENTITY;
  await import(pathToFileURL(join(template, "server.mjs")).href);
} catch (error) {
  console.error(
    JSON.stringify({
      error: {
        code: error.code === "EEXIST" ? "CONFIG_EXISTS" : "HOST_CONFIG_ERROR",
        message:
          "Use a fresh matching generated host, a trusted service origin, a private credential and an explicit policy array. Existing files are never overwritten.",
      },
    }),
  );
  process.exitCode = 1;
}
