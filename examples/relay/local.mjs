import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { listen } from "./server.mjs";
const secret = () => randomBytes(18).toString("hex");
const file = ".relay-local.json";
try {
  await writeFile(
    file,
    JSON.stringify({ database: secret(), alex: secret(), sam: secret() }),
    { mode: 0o600, flag: "wx" },
  );
} catch (e) {
  if (e.code !== "EEXIST") throw e;
}
const { database, alex, sam } = JSON.parse(await readFile(file, "utf8"));
execFileSync(
  "docker",
  ["compose", "-p", "relay-local", "up", "-d", "--wait", "postgres"],
  {
    stdio: "inherit",
    env: { ...process.env, RELAY_DATABASE_PASSWORD: database },
  },
);
const relay = await listen({
  DATABASE_URL: "postgresql://relay:" + database + "@127.0.0.1:55438/relay",
  RELAY_OWNER_PASSWORD: alex,
  RELAY_VIEWER_PASSWORD: sam,
  RELAY_MODEL: process.env.RELAY_MODEL || "qwen3:4b-instruct",
  RELAY_BASE_URL: "http://127.0.0.1:11434/v1",
  RELAY_INPUT_RATE: process.env.RELAY_INPUT_RATE,
  RELAY_OUTPUT_RATE: process.env.RELAY_OUTPUT_RATE,
});
console.log(
  "Relay • " +
    relay.url +
    "\nLocal sign-in passwords are in .relay-local.json (alex and sam). Keep this file private.",
);
