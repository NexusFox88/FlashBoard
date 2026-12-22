import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

async function load(explicit, fallback) {
  try {
    return parseEnv(await readFile(resolve(explicit || fallback), "utf8"));
  } catch (error) {
    if (!explicit && error.code === "ENOENT") return {};
    throw error;
  }
}

export async function privateConfig() {
  const service = await load(
    process.env.FLASHBOARD_SERVICE_ENV,
    "analytics-service/.env",
  );
  const project = await load(process.env.FLASHBOARD_CONFIG, ".flashboard.env");
  const env = { ...process.env };
  for (const key of [
    "FLASHBOARD_URL",
    "FLASHBOARD_ADMIN_TOKEN",
    "FLASHBOARD_CONNECTION_STRING",
    "FLASHBOARD_TIMEOUT_MS",
    "FLASHBOARD_TOKEN",
    "FLASHBOARD_ORIGIN",
    "FLASHBOARD_PROJECT_VALIDATION",
  ]) {
    if (env[key] === undefined && project[key] !== undefined)
      env[key] = project[key];
  }
  const instance = service.PUBLIC_APP_URL || "http://localhost:4170";
  env.FLASHBOARD_URL ??= instance;
  // A URL override must never redirect an instance's fallback credential.
  if (
    !env.FLASHBOARD_ADMIN_TOKEN &&
    !env.ADMIN_TOKEN &&
    service.ADMIN_TOKEN &&
    new URL(env.FLASHBOARD_URL).origin === new URL(instance).origin
  )
    env.FLASHBOARD_ADMIN_TOKEN = service.ADMIN_TOKEN;
  return env;
}
