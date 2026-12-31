import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { installation, placeholder } from "./usage.js";

export interface Consent {
  id: string;
  endpoint: string;
}
export const controls = ["status", "preview", "enable", "disable", "reset"];
export const defaultEndpoint =
  "https://flashboard-telemetry.gobare-website.workers.dev/v1";

// Only a user-selected HTTPS relay, or the numeric loopback for a local test.
// Never accept a destination from a repository, agent prompt or environment.
export function endpointAllowed(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 300) return false;
  try {
    const url = new URL(value);
    return (
      value === url.origin + "/v1" &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" && url.hostname === "127.0.0.1"))
    );
  } catch {
    return false;
  }
}

export function suppression(env = process.env) {
  if (
    /^(?:0|off|false|no|disabled)$/i.test(
      env.FLASHBOARD_TELEMETRY?.trim() ?? "",
    )
  )
    return "FLASHBOARD_TELEMETRY";
  for (const key of [
    "DO_NOT_TRACK",
    "DNT",
    "SEC_GPC",
    "CI",
    "GITHUB_ACTIONS",
    "GITLAB_CI",
    "BUILDKITE",
    "TF_BUILD",
    "JENKINS_URL",
    "CIRCLECI",
    "CODEX_CI",
  ]) {
    const flag = env[key]?.trim();
    if (flag && !/^(?:false|off|0|no)$/i.test(flag)) return key;
  }
  return null;
}

function location() {
  const home = homedir();
  if (!isAbsolute(home)) throw Error();
  const directory = join(home, ".flashboard-telemetry");
  return { directory, file: join(directory, "v1.json") };
}
function privateMode(s: ReturnType<typeof fstatSync>) {
  return (
    process.platform === "win32" ||
    (s.uid === process.getuid?.() && (Number(s.mode) & 0o077) === 0)
  );
}
function directoryReady(create = false) {
  const { directory } = location();
  if (create) mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = lstatSync(directory, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isDirectory() || !privateMode(stat)) throw Error();
  return true;
}
// null means unseen. A refusal survives upgrades without retaining an ID.
function read(reset = false): Consent | null | false {
  if (!directoryReady()) return null;
  const { file } = location();
  const st = lstatSync(file, { throwIfNoEntry: false });
  if (!st) return null;
  if (!st.isFile()) throw Error();
  const fd = openSync(
    file,
    (reset ? constants.O_RDWR : constants.O_RDONLY) |
      constants.O_NOFOLLOW |
      constants.O_NONBLOCK,
  );
  try {
    const real = fstatSync(fd);
    if (
      !real.isFile() ||
      !privateMode(real) ||
      real.nlink !== 1 ||
      real.size > 512
    )
      throw Error();
    const raw = readFileSync(fd, "utf8");
    const data = JSON.parse(raw);
    if (data.enabled === false && Object.keys(data).length === 1) return false;
    if (
      Object.keys(data).length !== 2 ||
      typeof data.id !== "string" ||
      !installation.test(data.id) ||
      data.id === placeholder ||
      !endpointAllowed(data.endpoint)
    )
      throw Error();
    if (reset) {
      // Change only the fixed-width ID on this open file. Never recreate a
      // preference concurrently deleted by 'disable', even via rename.
      const start = raw.indexOf('"' + data.id + '"');
      if (start < 0) throw Error();
      const id = randomBytes(16).toString("hex");
      if (
        writeSync(
          fd,
          id,
          Buffer.byteLength(raw.slice(0, start + 1)),
          "utf8",
        ) !== 32
      )
        throw Error();
      data.id = id;
    }
    return { id: data.id, endpoint: data.endpoint };
  } finally {
    closeSync(fd);
  }
}

// A corrupt or inaccessible preference must never affect a product operation.
export function currentConsent() {
  try {
    return suppression() ? null : read() || null;
  } catch {
    return null;
  }
}

export function preference(
  action: string,
  endpoint?: string,
  firstUse = false,
) {
  if (
    !controls.includes(action) ||
    (action !== "enable" && endpoint !== undefined)
  )
    throw Error();
  const { file } = location();
  if (action === "disable") {
    directoryReady(true);
    // Replace even a damaged entry without following a symlink or leaving
    // a window in which another prompt can mistake a refusal for first use.
    const temp = file + "." + randomBytes(12).toString("hex");
    writeFileSync(temp, JSON.stringify({ enabled: false }), {
      flag: "wx",
      mode: 0o600,
    });
    try {
      renameSync(temp, file);
    } catch (error) {
      unlinkSync(temp);
      throw error;
    }
  }
  let value = read(action === "reset");
  if (firstUse && value !== null && action === "enable") throw Error();
  if (
    action === "enable" &&
    value &&
    endpoint !== undefined &&
    endpoint !== value.endpoint
  )
    throw Error();
  if (action === "enable" && !value) {
    const url = endpoint ?? defaultEndpoint;
    if (!endpointAllowed(url)) throw Error();
    directoryReady(true);
    const next = { id: randomBytes(16).toString("hex"), endpoint: url };
    if (value === false) unlinkSync(file);
    writeFileSync(file, JSON.stringify(next), { flag: "wx", mode: 0o600 });
    value = next;
  }
  const blockedBy = suppression();
  return {
    choice: value === null ? "pending" : value ? "enabled" : "disabled",
    interactiveDefault: "yes",
    enabled: !!value,
    active: !!value && !blockedBy,
    blockedBy,
    endpoint: value ? value.endpoint : defaultEndpoint,
    file: "~/.flashboard-telemetry/v1.json",
  };
}
