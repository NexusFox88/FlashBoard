// Resolve the reviewed CLI only from the user's plugin home. Never search a checkout.
import { homedir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
function stop(message) {
  console.error("FlashBoard: " + message);
  process.exit(1);
}
const home = join(homedir(), ".config", "flashboard");
const cli = join(home, "node_modules", "@flash_board", "cli");
const version = JSON.parse(
  readFileSync(new URL("./.claude-plugin/plugin.json", import.meta.url)),
).version;
let config;
try {
  // Keep the service bundle's CLI working when the plugin updates first.
  if (
    ![version, "0.8.1"].includes(
      JSON.parse(readFileSync(join(cli, "package.json"))).version,
    )
  )
    throw Error();
  config = parseEnv(readFileSync(join(home, "plugin.env"), "utf8"));
} catch {
  stop(
    "Install @flash_board/cli@" +
      version +
      " in ~/.config/flashboard and configure plugin.env. See the plugin README.",
  );
}
let url;
try {
  url = new URL(config.FLASHBOARD_URL);
} catch {
  stop("Set FLASHBOARD_URL in plugin.env.");
}
if (
  url.username ||
  url.password ||
  url.search ||
  url.hash ||
  url.pathname !== "/" ||
  !(
    url.protocol === "https:" ||
    (url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  ) ||
  !config.FLASHBOARD_TOKEN?.trim()
)
  stop(
    "Use an HTTPS service origin or local loopback and a scoped FLASHBOARD_TOKEN.",
  );
for (const key of Object.keys(process.env))
  if (
    (key.startsWith("FLASHBOARD_") && key !== "FLASHBOARD_TELEMETRY") ||
    key === "ADMIN_TOKEN" ||
    key === "BASE_URL"
  )
    delete process.env[key];
for (const key of [
  "FLASHBOARD_URL",
  "FLASHBOARD_TOKEN",
  "FLASHBOARD_MCP_OUTPUT_DIR",
  "FLASHBOARD_CONNECTION_STRING",
  "FLASHBOARD_TIMEOUT_MS",
  "FLASHBOARD_ORIGIN",
])
  if (config[key]) process.env[key] = config[key];
if (
  /^(?:0|off|false|no|disabled)$/i.test(
    config.FLASHBOARD_TELEMETRY?.trim() ?? "",
  )
)
  process.env.FLASHBOARD_TELEMETRY = "0";
const main = join(cli, "dist", "index.js");
process.argv = [process.execPath, main, "mcp"];
await import(pathToFileURL(main).href);
