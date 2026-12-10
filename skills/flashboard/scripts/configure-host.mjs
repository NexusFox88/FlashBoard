#!/usr/bin/env node
import { readFile, writeFile, appendFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { parseEnv } from "node:util";

async function readConfig(path, required) {
  try {
    return parseEnv(await readFile(resolve(path), "utf8"));
  } catch (error) {
    if (!required && error.code === "ENOENT") return {};
    throw error;
  }
}
try {
  const [target, dashboardId, policyFile, ...extra] = process.argv.slice(2);
  if (!target || !dashboardId || !policyFile || extra.length)
    throw new Error("arguments");
  const service = await readConfig(
    process.env.FLASHBOARD_SERVICE_ENV || "analytics-service/.env",
    !!process.env.FLASHBOARD_SERVICE_ENV,
  );
  const project = await readConfig(
    process.env.FLASHBOARD_CONFIG || ".flashboard.env",
    !!process.env.FLASHBOARD_CONFIG,
  );
  const token =
    process.env.FLASHBOARD_ADMIN_TOKEN ??
    project.FLASHBOARD_ADMIN_TOKEN ??
    process.env.ADMIN_TOKEN ??
    service.ADMIN_TOKEN;
  const url =
    process.env.FLASHBOARD_URL ??
    project.FLASHBOARD_URL ??
    service.PUBLIC_APP_URL ??
    "http://localhost:4170";
  const parsed = new URL(url);
  if (
    !token ||
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !== "/"
  )
    throw new Error("configuration");
  const policy = JSON.parse(await readFile(resolve(policyFile), "utf8"));
  if (!Array.isArray(policy)) throw new Error("policy");
  const directory = resolve(target);
  // Only configure a generated host. Never print its configuration or credentials.
  const defaults = parseEnv(
    await readFile(join(directory, ".env.example"), "utf8"),
  );
  if (
    defaults.HOST_ORIGIN !== "http://127.0.0.1:4175" ||
    defaults.PORT !== "4175"
  )
    throw new Error("host");
  const values = {
    FLASHBOARD_URL: parsed.origin,
    FLASHBOARD_IFRAME_ORIGIN: new URL(service.PUBLIC_APP_URL || url).origin,
    FLASHBOARD_ADMIN_TOKEN: token,
    FLASHBOARD_DASHBOARD_ID: dashboardId,
    FLASHBOARD_ROW_FILTERS: JSON.stringify(policy),
    HOST_ORIGIN: defaults.HOST_ORIGIN,
    PORT: defaults.PORT,
    SESSION_TTL_SECONDS: defaults.SESSION_TTL_SECONDS || "900",
  };
  // Single quotes are literal in dotenv. Reject delimiters rather than transform secrets.
  if (Object.values(values).some((value) => /['\r\n\0]/.test(value)))
    throw new Error("encoding");
  await appendFile(join(directory, ".gitignore"), "\n.env\n", { mode: 0o600 });
  await writeFile(
    join(directory, ".env"),
    Object.entries(values)
      .map(([key, value]) => `${key}='${value}'`)
      .join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log(JSON.stringify({ configured: true, localPreview: true }));
} catch (error) {
  console.error(
    JSON.stringify({
      error: {
        code: error.code === "EEXIST" ? "CONFIG_EXISTS" : "HOST_CONFIG_ERROR",
        message:
          "Could not create local host configuration. Provide a new generated host directory, dashboard ID, explicit row-policy JSON file and readable private service configuration. Existing .env files are never overwritten; values are not logged.",
      },
    }),
  );
  process.exitCode = 1;
}
