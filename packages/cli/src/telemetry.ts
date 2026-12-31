import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { request as http } from "node:http";
import { request as https } from "node:https";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { currentConsent, preference } from "./consent.js";
import {
  operations,
  placeholder,
  release,
  validUsage,
  type Surface,
  type Usage,
} from "./usage.js";

function buildVersion() {
  const v = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ).version;
  return typeof v === "string" && release.test(v) ? v : "dev";
}
function metadata() {
  const { platform, arch } = process;
  return {
    version: buildVersion(),
    os:
      platform === "win32"
        ? "windows"
        : ["darwin", "linux"].includes(platform)
          ? platform
          : "other",
    arch: arch === "x64" ? "amd64" : arch === "arm64" ? "arm64" : "other",
  };
}
export function telemetryCommand(
  surface: "sdk" | "cli",
  action: string,
  url?: string,
) {
  const status = preference(action, url);
  if (action !== "preview") return status;
  return {
    ...status,
    example: {
      id: placeholder,
      surface,
      operation: surface === "cli" ? "connect" : "inspect",
      result: "ok",
      ...metadata(),
    },
    operations,
  };
}

function post(url: string, body: string, uuid: string) {
  return new Promise<number>((resolve, reject) => {
    const request = url.startsWith("https:") ? https : http;
    const req = request(
      url,
      {
        method: "POST",
        agent: false,
        signal: AbortSignal.timeout(5500),
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          "x-flashboard-event": uuid,
        },
      },
      (res) => {
        resolve(res.statusCode ?? 0);
        res.destroy();
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

export async function deliver(event: unknown) {
  if (!validUsage(event)) return;
  const uuid = randomUUID();
  const body = JSON.stringify(event);
  for (let attempt = 0; attempt < 2; attempt++) {
    const consent = currentConsent();
    if (!consent || consent.id !== event.id) return;
    const status = await post(consent.endpoint, body, uuid).catch(() => 0);
    if ((status > 0 && status < 500) || attempt === 1) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

let pending = 0;
export function track(surface: Surface, operation: string, result: string) {
  try {
    if (!operations[surface].includes(operation)) return;
    const consent = currentConsent();
    if (!consent) return;
    const event: Usage = {
      id: consent.id,
      surface,
      operation,
      result,
      ...metadata(),
    };
    if (!validUsage(event)) return;
    if (surface === "mcp") {
      if (pending >= 4) return;
      pending++;
      void deliver(event)
        .catch(() => {})
        .finally(() => {
          pending--;
        });
      return;
    }

    // One short-lived process. Pass only the validated event over stdin, never
    // the caller's argv, NODE_OPTIONS, credentials or project environment.
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL("./telemetry-send.js", import.meta.url))],
      {
        cwd: homedir(),
        windowsHide: true,
        detached: true,
        env:
          process.platform === "win32"
            ? { USERPROFILE: homedir(), SystemRoot: process.env.SystemRoot }
            : { HOME: homedir() },
        stdio: ["pipe", "ignore", "ignore"],
      },
    );
    child.on("error", () => {});
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(event));
    child.unref();
  } catch {
    /* Optional usage reporting never changes the product result. */
  }
}
