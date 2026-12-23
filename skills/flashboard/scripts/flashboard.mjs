#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import { parseEnv } from "node:util";
import { spawn } from "node:child_process";
const fail = (code, message) => {
  process.stderr.write(JSON.stringify({ error: { code, message } }) + "\n");
  process.exit(1);
};
async function config(path, explicit) {
  try {
    return parseEnv(await readFile(resolve(path), "utf8"));
  } catch (error) {
    if (!explicit && error.code === "ENOENT") return {};
    fail(
      "CONFIG_ERROR",
      "Cannot read FlashBoard configuration. Check the selected private dotenv file; its contents are not logged.",
    );
  }
}
const service = await config(
  process.env.FLASHBOARD_SERVICE_ENV || "analytics-service/.env",
  !!process.env.FLASHBOARD_SERVICE_ENV,
);
const project = await config(
  process.env.FLASHBOARD_CONFIG || ".flashboard.env",
  !!process.env.FLASHBOARD_CONFIG,
);
// Config files may supply only product connection settings, never NODE_OPTIONS/PATH or executable injection.
const allowed = [
  "FLASHBOARD_URL",
  "FLASHBOARD_ADMIN_TOKEN",
  "FLASHBOARD_CONNECTION_STRING",
  "FLASHBOARD_TIMEOUT_MS",
  "FLASHBOARD_TOKEN",
  "FLASHBOARD_ORIGIN",
  "FLASHBOARD_PROJECT_VALIDATION",
];
const env = { ...process.env };
for (const key of allowed)
  if (env[key] === undefined && project[key] !== undefined)
    env[key] = project[key];
if (
  env.FLASHBOARD_ADMIN_TOKEN === undefined &&
  env.ADMIN_TOKEN === undefined &&
  service.ADMIN_TOKEN
)
  env.FLASHBOARD_ADMIN_TOKEN = service.ADMIN_TOKEN;
if (env.FLASHBOARD_URL === undefined)
  env.FLASHBOARD_URL = service.PUBLIC_APP_URL || "http://localhost:4170";
let cli;
try {
  const lookup = createRequire(resolve("package.json"));
  for (const base of lookup.resolve.paths("@flash_board/cli") ?? []) {
    try {
      const manifestPath = resolve(base, "@flash_board/cli/package.json");
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      if (manifest.name !== "@flash_board/cli" || !manifest.bin?.flashboard)
        continue;
      cli = resolve(dirname(manifestPath), manifest.bin.flashboard);
      break;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  if (!cli) throw new Error("CLI missing");
} catch {
  fail(
    "CLI_NOT_INSTALLED",
    "Install @flash_board/cli@0.4.3 in this application directory, then retry.",
  );
}
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: process.cwd(),
  env,
  stdio: "inherit",
});
child.once("error", () =>
  fail("CLI_START_FAILED", "Could not start the installed FlashBoard CLI."),
);
child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
