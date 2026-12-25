#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import { privateConfig } from "./private-config.mjs";
import { spawn } from "node:child_process";
const fail = (code, message) => {
  process.stderr.write(JSON.stringify({ error: { code, message } }) + "\n");
  process.exit(1);
};
const env = await privateConfig().catch(() =>
  fail(
    "CONFIG_ERROR",
    "Check the selected private configuration and service origin. Values are never logged.",
  ),
);
// A local presence check for recovery. Never launch a CLI or expose a value.
if (process.argv[2] === "config-status") {
  if (process.argv.length !== 3)
    fail("INVALID_ARGUMENT", "config-status takes no arguments.");
  process.stdout.write(
    JSON.stringify({
      serviceCredential: Boolean(
        env.FLASHBOARD_TOKEN || env.FLASHBOARD_ADMIN_TOKEN || env.ADMIN_TOKEN,
      ),
      connectionString: Boolean(env.FLASHBOARD_CONNECTION_STRING),
    }) + "\n",
  );
  process.exitCode = 0;
} else {
  await runCli();
}
async function runCli() {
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
      "Use the application with @flash_board/cli@0.6.0 installed, then retry.",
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
}
