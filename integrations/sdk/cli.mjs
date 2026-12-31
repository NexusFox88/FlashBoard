import { parseArgs } from "node:util";
import { firstUse } from "../../packages/cli/src/first-use.ts";
import { telemetryCommand, track } from "../../packages/cli/src/telemetry.ts";
import {
  readFile,
  writeFile,
  readdir,
  mkdir,
  rmdir,
  unlink,
  rename,
  mkdtemp,
  rm,
} from "node:fs/promises";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import {
  stat,
  digest,
  checkProjectPath,
} from "../../packages/cli/src/project-files.ts";
import { selectBinding, checkScope } from "./bindings.mjs";
import { inspectProject } from "./inspect.mjs";
import { discover, render } from "./profiles.mjs";

const { version } = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
const argv = process.argv.slice(2);
function fail(code, message, bindings = []) {
  throw Object.assign(new Error(message), {
    issue: { code, message, bindings },
  });
}
async function inspect(path) {
  await checkProjectPath(path, fail);
  return stat(path);
}
async function read(file) {
  const st = await inspect(file);
  if (!st) return null;
  if (!st.isFile() || st.size > 2 * 1024 * 1024)
    fail("UNSUPPORTED_FILE", "Expected a regular project file at " + file);
  return readFile(file, "utf8");
}
async function exists(dir) {
  return (await inspect(dir))?.isDirectory() ?? false;
}

// App Router groups are invisible in the URL. Check them before creating either route.
async function checkRoutes(dir, segments, target) {
  if (!(await exists(dir))) return;
  for (const child of await readdir(dir)) {
    const path = dir + "/" + child;
    if (/^\(.+\)$/.test(child)) await checkRoutes(path, segments, target);
    else if (segments.length) {
      if (
        child === segments[0] ||
        (/^\[.+\]$/.test(child) && /^\[.+\]$/.test(segments[0]))
      )
        await checkRoutes(path, segments.slice(1), target);
    } else if (
      /^(route|page)\.(ts|js|tsx|jsx|mdx)$/.test(child) &&
      path !== target
    )
      fail("CONFLICT", "Existing route at " + path);
  }
}

const modules = "flashboard/node_modules",
  receipt = modules + "/.flashboard-sha256";
async function tree(path, root = true) {
  const entries = [];
  for (const entry of (await readdir(path)).sort()) {
    const child = path + "/" + entry;
    if (entry === ".flashboard-sha256" && root) continue;
    const info = await stat(child);
    if (info?.isSymbolicLink() || !(info?.isDirectory() || info?.isFile()))
      fail(
        "CONFLICT",
        "Unexpected dependency entry. Review " + modules + " manually.",
      );
    entries.push([
      entry,
      info.isDirectory()
        ? await tree(child, false)
        : digest(await readFile(child)),
    ]);
  }
  return digest(JSON.stringify(entries));
}
let requestedQuery;
async function plan() {
  const inputs = {};
  const saved = await read("flashboard/query.json");
  let ref = requestedQuery;
  if (saved !== null) {
    let stored;
    try {
      stored = JSON.parse(saved)?.reference;
    } catch {}
    if (
      !stored ||
      typeof stored !== "string" ||
      stored === "auto" ||
      (ref !== undefined && ref !== "auto" && ref !== stored)
    )
      fail(
        "CONFLICT",
        "Existing query binding differs. Restore or undo it first.",
      );
    ref = stored;
  }
  let query;
  if (ref !== undefined) {
    const hashes = new Map();
    const scan = await inspectProject(async (file) => {
      const value = await read(file);
      if (value !== null) hashes.set(file, digest(value));
      return value;
    }, inspect);
    query = selectBinding(scan, ref, fail);
    inputs.queryHash = hashes.get(query.file);
  }
  const profile = await discover(
    async (path) => (inputs[path] = await read(path)),
    exists,
    fail,
    query,
  );
  if (query) {
    checkScope(profile, query, fail);
    profile.query = query;
  }
  const files = render(profile, version);
  const { app, page } = profile;
  for (const [route, suffix] of [
    [page, "page.jsx"],
    [app + "/api/flashboard", "route.ts"],
  ]) {
    await checkRoutes(
      app,
      route
        .slice(app.length + 1)
        .split("/")
        .filter((p) => !p.startsWith("(")),
      route + "/" + suffix,
    );
  }
  const paths = Object.keys(files);
  let count = 0;
  for (const path of paths) {
    const previous = await read(path);
    if (previous === null) continue;
    if (previous !== files[path])
      fail(
        "CONFLICT",
        "Preserving existing or edited file " +
          path +
          ". Review your changes before retrying.",
      );
    count++;
  }
  if (count && count !== paths.length)
    fail(
      "CONFLICT",
      "Partial installation. Restore the missing files before retrying.",
    );
  if (!count && (await inspect("flashboard")))
    fail("CONFLICT", "The flashboard directory already exists.");
  let state = count ? "detached" : "ready";
  if (count && (await inspect(modules))) {
    const sha = await read(receipt);
    if (!sha || sha !== (await tree(modules)))
      fail(
        "CONFLICT",
        "Installed dependencies changed. Review " + modules + " manually.",
      );
    state = "installed";
  }
  const url = page.slice(app.length).replace(/\/\([^)]+\)/g, "");
  return {
    files,
    public: {
      version,
      state,
      profile,
      url,
      paths,
      digest: digest(JSON.stringify({ profile, files, inputs, state })),
    },
  };
}

async function install(before) {
  const temp = await mkdtemp(join(process.cwd(), ".flashboard-"));
  const written = [],
    dirs = [];
  try {
    await writeFile(
      join(temp, "package.json"),
      before.files["flashboard/package.json"],
      { flag: "wx" },
    );
    const result = spawnSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      [
        "install",
        "--prefix",
        temp,
        "--ignore-scripts",
        "--omit=peer",
        "--no-bin-links",
        "--no-audit",
        "--no-fund",
        "--workspaces=false",
        "--package-lock=false",
        "--no-save",
      ],
      { cwd: temp, stdio: "pipe", timeout: 120000 },
    );
    const deps = join(temp, "node_modules");
    if (
      result.status !== 0 ||
      !(await stat(join(deps, "@flash_board/sdk/dist/index.js")))
    )
      fail(
        "INSTALL_FAILED",
        "npm could not install @flash_board/sdk@" +
          version +
          ". Check registry access and retry.",
      );
    await writeFile(join(deps, ".flashboard-sha256"), await tree(deps), {
      flag: "wx",
    });
    if ((await plan()).public.digest !== before.public.digest)
      fail("STALE_PLAN", "Project changed. Run plan again.");
    if (before.public.state === "ready") {
      for (const [file, content] of Object.entries(before.files)) {
        await inspect(file);
        const made = await mkdir(dirname(file), { recursive: true });
        if (made) dirs.push(dirname(file));
        await writeFile(file, content, { flag: "wx" });
        written.push(file);
      }
    }
    if (await inspect(modules))
      fail("CONFLICT", "The dependency directory is occupied.");
    await rename(deps, modules);
  } catch (error) {
    for (const file of written.reverse())
      if ((await read(file)) === before.files[file]) await unlink(file);
    for (const dir of dirs.reverse()) await rmdir(dir).catch(() => {});
    throw error;
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
}
async function undo(current) {
  if (current.public.state === "installed")
    await rm(modules, { recursive: true });
  for (const [file, content] of Object.entries(current.files).reverse()) {
    if ((await read(file)) !== content)
      fail("CONFLICT", "File changed during undo.");
    await unlink(file);
  }
  await rmdir("flashboard").catch(() => {});
}

let operation;
let outcome = "ok";
let reporting = false;
async function main() {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      query: { type: "string" },
      diff: { type: "boolean" },
      expect: { type: "string" },
      help: { type: "boolean" },
    },
  });
  const [action] = positionals;
  if (values.help || !action)
    return console.log(
      "flashboard-sdk inspect | plan [--diff] | add | status | undo [--query auto|file.ts#export] [--json] [--expect SHA256]\nflashboard-sdk telemetry status|preview|enable [relay-url]|disable|reset (first interactive use defaults to Yes, n declines, s skips)",
    );
  if (action === "telemetry") {
    if (
      positionals.length < 2 ||
      positionals.length > 3 ||
      Object.keys(values).some((k) => k !== "json")
    )
      fail(
        "USAGE",
        "Expected telemetry status, preview, enable [relay-url], disable or reset.",
      );
    try {
      return console.log(
        JSON.stringify(telemetryCommand("sdk", positionals[1], positionals[2])),
      );
    } catch {
      fail(
        "TELEMETRY_CONFIG",
        "Check the private telemetry preference and relay URL. Disable before switching relays.",
      );
    }
  }
  if (action === "inspect" && positionals.length === 1) {
    operation = "inspect";
    reporting = await firstUse("sdk", operation);
    const result = await inspectProject(read, inspect);
    if (result.truncated) outcome = "incomplete";
    else if (!result.bindings.length) outcome = "no_match";
    return console.log(
      JSON.stringify({ version, ...result }, null, values.json ? undefined : 2),
    );
  }
  if (
    positionals.length !== 1 ||
    !["plan", "add", "status", "undo"].includes(action)
  )
    fail("USAGE", "Expected plan, add, status or undo.");
  requestedQuery = values.query;
  operation = action;
  if ((action === "plan" || action === "add") && requestedQuery !== undefined)
    operation += requestedQuery === "auto" ? "_auto" : "_query";
  reporting = await firstUse("sdk", operation);
  let current = await plan();
  if (
    (action === "add" && current.public.state === "installed") ||
    (action === "undo" && current.public.state === "ready")
  )
    outcome = "unchanged";
  if (values.expect !== undefined && values.expect !== current.public.digest)
    fail("STALE_PLAN", "Project changed. Review a new plan.");
  if (action === "add" && current.public.state !== "installed") {
    if (current.public.profile.query && !values.expect)
      fail(
        "REVIEW_REQUIRED",
        "Review plan --query file.ts#export --diff and pass its digest to add --expect.",
      );
    await install(current);
    current = await plan();
  }
  if (action === "undo" && current.public.state !== "ready")
    await undo(current);
  const result = {
    ...current.public,
    action,
    state:
      action === "add"
        ? "installed"
        : action === "undo"
          ? "removed"
          : current.public.state,
  };
  if (values.diff) result.generated = current.files;
  if (values.json) return console.log(JSON.stringify(result));
  const { profile: p } = result;
  console.log(
    `FlashBoard ${version} · ${result.state}\n${p.db.driver} · ${p.db.file}#${p.db.name}\n${p.auth} · ${p.policy}\n${result.paths.join("\n")}\n${result.digest}`,
  );
  if (values.diff)
    for (const [file, text] of Object.entries(current.files))
      console.log("\n--- " + file + "\n" + text);
  if (result.state === "installed")
    console.log(
      "Start your app and open " +
        result.url +
        ". Review row access before shipping.",
    );
}
try {
  await main();
  if (reporting && operation) track("sdk", operation, outcome);
} catch (e) {
  const issue = e.issue ?? {
    code: "INSPECTION_FAILED",
    message:
      "Check project permissions, package.json, command options and Node version.",
  };
  if (reporting && operation)
    track(
      "sdk",
      operation,
      {
        QUERY_REQUIRED: "no_match",
        INCOMPLETE_SCAN: "incomplete",
        AMBIGUOUS_QUERY: "ambiguous",
        SCOPE_MISMATCH: "scope_mismatch",
        REVIEW_REQUIRED: "review_required",
        CONFLICT: "conflict",
        STALE_PLAN: "conflict",
        NEXT_REQUIRED: "unsupported",
        DATABASE_BINDING_REQUIRED: "unsupported",
        BINDING_REQUIRED: "unsupported",
      }[issue.code] ?? "error",
    );
  if (argv.includes("--json")) console.log(JSON.stringify({ error: issue }));
  else console.error(issue.code + ": " + issue.message);
  process.exitCode = 1;
}
