#!/usr/bin/env node
import { cpSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
function main() {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      "create-relay [directory] [--no-start | --local]\nDefault: install and open a local synthetic demo. --local uses Docker Compose and Ollama. --no-start only installs.",
    );
    return;
  }
  if (parseInt(process.versions.node) < 22)
    throw Error("Use Node.js 22 or later.");
  const positional = args.filter((a) => !a.startsWith("-"));
  const flags = args.filter((a) => a.startsWith("-") && a !== "--");
  if (
    positional.length > 1 ||
    flags.length > 1 ||
    flags.some((f) => !["--local", "--no-start"].includes(f))
  )
    throw Error("Run create-relay --help for supported options.");
  const name = positional[0] ?? "relay";
  const cwd = resolve(name);
  try {
    mkdirSync(cwd);
  } catch (e) {
    if (e.code === "EEXIST")
      throw Error("Choose a new folder. Nothing in " + cwd + " was changed.");
    throw e;
  }
  const template = fileURLToPath(new URL("template", import.meta.url));
  for (const entry of readdirSync(template))
    cpSync(resolve(template, entry), resolve(cwd, entry), {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
  renameSync(resolve(cwd, "lock.json"), resolve(cwd, "package-lock.json"));
  renameSync(resolve(cwd, "ignore.txt"), resolve(cwd, ".gitignore"));
  const npm = (...args) => {
    const result = spawnSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      args,
      { cwd, stdio: "inherit", shell: process.platform === "win32" },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  };
  console.log("Relay • " + cwd);
  npm("ci", "--include=dev", "--no-audit", "--no-fund");
  console.log(
    "Run inside that directory: npm run demo (sample data) or npm run local (PostgreSQL + Ollama).",
  );
  if (!flags.includes("--no-start"))
    npm("run", flags.includes("--local") ? "local" : "demo");
}
try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
