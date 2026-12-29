import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { parseEnv } from "node:util";
import { createInterface } from "node:readline/promises";
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { scenarioContract } from "./add-scenarios.js";
import { createDemo } from "./demo.js";
import {
  checkPath,
  digest,
  inspect,
  parseAdd,
  projectRoot,
  stat,
  stop,
  targets,
  templates,
  type Layout,
} from "./add-plan.js";

type Receipt = {
  root: string;
  target: string;
  framework: string;
  port: number;
  project: string;
  approval: string;
  files: Record<string, string>;
  dirs: string[];
  dependencies?: string;
  compose?: string;
  complete: boolean;
};
const modules = "flashboard/node_modules";
const checksums = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([k, v]) => [k, digest(v)]));
async function hashFile(path: string) {
  await checkPath(path);
  const info = await stat(path);
  if (!info) return null;
  if (!info.isFile()) return "conflict";
  return digest(await readFile(path));
}
// npm installs into an exclusive staging area. Never follow links when comparing it.
async function tree(path: string): Promise<string> {
  await checkPath(path);
  const rows = [];
  for (const item of (await readdir(path, { withFileTypes: true })).sort(
    (a, b) => a.name.localeCompare(b.name, "en"),
  )) {
    const file = join(path, item.name);
    if (item.isDirectory()) rows.push([item.name, await tree(file)]);
    else if (item.isFile()) rows.push([item.name, await hashFile(file)]);
    else
      stop(
        "UNSAFE_PATH",
        "Unexpected link in installed files. Review the directory manually.",
      );
  }
  return digest(JSON.stringify(rows));
}
async function conflicts(root: string, files: string[], layout: Layout) {
  const paths = new Set(["flashboard"]);
  if (layout.framework === "next") {
    // Route groups don't contribute to a public URL.
    async function routes(folder: string, segments: string[]) {
      const current = join(root, folder);
      await checkPath(current);
      const info = await stat(current);
      if (!info) return;
      if (!info.isDirectory()) {
        paths.add(folder);
        return;
      }
      if (segments.length === 1) paths.add(folder + "/" + segments[0]);
      else await routes(folder + "/" + segments[0], segments.slice(1));
      for (const item of await readdir(current, { withFileTypes: true })) {
        if (/^\(.+\)$/.test(item.name))
          await routes(folder + "/" + item.name, segments);
      }
    }
    await routes(layout.app, ["analytics"]);
    await routes(layout.app, ["api", "flashboard"]);
  }
  files.forEach((name) => paths.add(name));
  const result: string[] = [];
  for (const path of paths) {
    if (result.some((p) => path.startsWith(p + "/"))) continue;
    await checkPath(join(root, path));
    if (await stat(join(root, path))) result.push(path);
  }
  return result;
}
function run(
  command: string,
  args: string[],
  cwd: string,
  env = process.env,
  interactive = false,
) {
  return new Promise<void>((ok, fail) => {
    const proc = spawn(command, args, {
      cwd,
      env,
      stdio: interactive ? "inherit" : "ignore",
    });
    proc.once("error", fail);
    proc.once("exit", (code) =>
      code === 0 ? ok() : fail(new Error("process failed")),
    );
  });
}
async function portCheck(port: number) {
  const socket = createServer();
  await new Promise<void>((yes, no) => {
    socket.once("error", no);
    socket.listen(port, "127.0.0.1", () => socket.close(() => yes()));
  }).catch(() =>
    stop(
      "PORT_IN_USE",
      "Choose a free loopback port with --port and review the new plan.",
    ),
  );
}
async function compare(r: Receipt) {
  const keep: string[] = [],
    remove: string[] = [];
  for (const [file, hash] of Object.entries(r.files)) {
    const actual = await hashFile(join(r.root, file));
    if (actual === hash) remove.push(file);
    else if (actual !== null) keep.push(file);
  }
  if (r.dependencies) {
    const path = join(r.root, modules);
    await checkPath(path);
    if (await stat(path)) {
      if ((await tree(path)) === r.dependencies) remove.push(modules);
      else keep.push(modules);
    }
  }
  return { remove, conflicts: keep };
}
async function cleanup(r: Receipt, store: string) {
  const pending: string[] = [];
  if (r.project) {
    const service = join(store, "demo/service");
    try {
      const yaml = await hashFile(join(service, "compose.yaml"));
      if (
        yaml &&
        (!r.compose || yaml === r.compose) &&
        /^flashboard-demo-[0-9a-f]{24}$/.test(r.project)
      ) {
        await run(
          "docker",
          [
            "compose",
            "--project-name",
            r.project,
            "-f",
            "compose.yaml",
            "down",
            "--volumes",
          ],
          service,
        );
      } else if (r.complete || yaml) throw Error();
    } catch {
      pending.push("Docker project " + r.project);
    }
  }
  let removed: string[] = [],
    kept: string[] = [];
  try {
    const changed = await compare(r);
    kept = changed.conflicts;
    for (const file of changed.remove) {
      const path = join(r.root, file);
      if (file === modules) {
        if ((await tree(path)) === r.dependencies)
          await rm(path, { recursive: true });
        else {
          kept.push(file);
          continue;
        }
      } else if ((await hashFile(path)) === r.files[file]) await unlink(path);
      else {
        kept.push(file);
        continue;
      }
      removed.push(file);
    }
    for (const dir of [...r.dirs].reverse()) {
      const path = join(r.root, dir);
      await checkPath(path);
      try {
        await rmdir(path);
      } catch (e) {
        if (
          !["ENOENT", "ENOTEMPTY", "EEXIST"].includes(
            (e as NodeJS.ErrnoException).code ?? "",
          )
        )
          throw e;
      }
    }
  } catch {
    pending.push("Review generated files and links before retrying undo.");
  }
  if (!pending.length) await rm(store, { recursive: true, force: true });
  return { removed, conflicts: kept, pending };
}
async function start(r: Receipt, store: string) {
  if (!r.complete || !r.port)
    stop(
      "DEMO_REQUIRED",
      "run-app requires an installation created with --demo.",
    );
  await portCheck(r.port);
  const file = join(store, "demo/host/.env");
  await checkPath(file);
  const env = parseEnv(await readFile(file, "utf8"));
  const next = r.framework === "next";
  const route = next ? "/analytics" : "/analytics.html";
  process.stderr.write("Sample analytics at " + env.HOST_ORIGIN + route + "\n");
  await run(
    process.execPath,
    next
      ? [requireNext(r.root), "start", "-H", "127.0.0.1", "-p", String(r.port)]
      : ["flashboard/server.mjs"],
    r.root,
    {
      ...process.env,
      APP_ORIGIN: env.HOST_ORIGIN,
      FLASHBOARD_URL: env.FLASHBOARD_URL,
      FLASHBOARD_ISSUER: env.FLASHBOARD_ISSUER,
      FLASHBOARD_SAMPLE: "orders",
      FLASHBOARD_DASHBOARD_ID: env.FLASHBOARD_DASHBOARD_ID,
    },
    true,
  );
}
function requireNext(root: string) {
  return createRequire(join(root, "package.json")).resolve(
    "next/dist/bin/next",
  );
}
async function choose() {
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    stop("USAGE_ERROR", "Pass a target and --json without a terminal.");
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await rl.question(
      "1 Dashboard   2 Single chart   3 Analytics API\n4 AI usage   5 Customer activity   6 Revenue   7 Workspace activity   Enter to cancel\n> ",
    );
    if (!answer) return;
    if (!/^[1-7]$/.test(answer)) stop("USAGE_ERROR", "Choose 1 through 7.");
    return targets[Number(answer) - 1];
  } finally {
    rl.close();
  }
}
export async function integrate(args: string[]) {
  const opts = parseAdd(args);
  const root = await projectRoot(opts.dir);
  const store = join(
    await realpath(homedir()),
    ".flashboard",
    "add",
    digest(root),
  );
  if (relative(root, store).split("/")[0] !== "..")
    stop(
      "UNSAFE_PATH",
      "Select a project outside the private state directory.",
    );
  await checkPath(store);
  const record = join(store, "receipt.json");
  await checkPath(record);
  const receipt: Receipt | undefined = (await stat(record))
    ? JSON.parse(await readFile(record, "utf8"))
    : undefined;
  if (receipt) {
    if (
      receipt.root !== root ||
      [...Object.keys(receipt.files), ...receipt.dirs].some(
        (p) => !p || p.includes("..") || !/^([\w.-]+\/)*[\w.-]+$/.test(p),
      )
    )
      stop(
        "INVALID_RECEIPT",
        "Review local installation state before continuing.",
      );
    if (args[0] === "run-app") {
      await checkPath(join(root, "flashboard"));
      return start(receipt, store);
    }
    const changes = await compare(receipt);
    if (opts.undo) {
      const plan = {
        action: "undo",
        ...changes,
        resources: receipt.project ? [receipt.project] : [],
        approval: digest(JSON.stringify({ receipt, changes })),
      };
      if (!opts.apply)
        return {
          ...plan,
          confirm: [
            "undo",
            ...(opts.dir ? ["--dir", opts.dir] : []),
            "--apply",
            plan.approval,
          ],
        };
      if (opts.apply !== plan.approval)
        stop("STALE_PLAN", "Run undo again and review changes.");
      const result = await cleanup(receipt, store);
      if (result.pending.length)
        stop(
          "CLEANUP_REQUIRED",
          "Cleanup incomplete. Retry undo after inspection.",
          result,
        );
      return { action: "undone", ...result };
    }
    if (
      !receipt.complete ||
      receipt.port !== opts.port ||
      receipt.target !== (opts.target ?? "dashboard") ||
      changes.conflicts.length ||
      changes.remove.length !== Object.keys(receipt.files).length + 1
    )
      stop("PROJECT_CHANGED", "Review undo before installing again.", {
        conflicts: changes.conflicts,
      });
    return {
      action: "unchanged",
      files: [],
      target: receipt.target,
      undo: "flashboard undo",
    };
  }
  if (opts.undo || args[0] === "run-app") {
    if (opts.undo) return { action: "unchanged", files: [] };
    stop("DEMO_REQUIRED", "Install a local example with add --demo first.");
  }
  const layout = await inspect(root);
  const { framework, entries, candidates, lock, app, automatic } = layout;
  const info = {
    framework,
    entries,
    candidates,
    lock,
    directory: app || ".",
    automatic,
  };
  if (!layout.supported) {
    const next =
      framework === "web"
        ? "Use an iframe and implement POST /api/flashboard on your authenticated backend. See https://flashboard.mintlify.app/embedding."
        : framework === "workspace"
          ? "Select one app with --dir."
          : "Choose a single Next.js App Router or Vite React root with --dir.";
    if (opts.apply) stop("UNSUPPORTED_LAYOUT", next);
    return { ...info, files: [], next };
  }
  const target = opts.interactive
    ? await choose()
    : (opts.target ?? "dashboard");
  if (!target) return { action: "cancelled", files: [] };
  const files = await templates(layout, target);
  const hashes = checksums(files);
  const names = Object.keys(files);
  const collisions = await conflicts(root, names, layout);
  const route = framework === "next" ? "/analytics" : "/analytics.html";
  const contract = scenarioContract(target);
  const plan = {
    ...info,
    action: "preview",
    target,
    route,
    ...(contract ? { contract } : {}),
    files: hashes,
    conflicts: collisions,
    dependencies: { "@flash_board/client": "0.8.1" },
    install: automatic
      ? "Isolated npm install under flashboard/. Host dependencies and lock unchanged."
      : "Manual only. Use your package manager to install @flash_board/client@0.8.1. No lockfile changes.",
    environment: [
      "APP_ORIGIN",
      "FLASHBOARD_URL",
      "FLASHBOARD_DASHBOARD_ID",
      "FLASHBOARD_ISSUER",
    ],
    requires: opts.demo
      ? [
          "Node 22.20+",
          "Docker Compose",
          "127.0.0.1:" + opts.port,
          "private sample service",
        ]
      : ["FlashBoard 0.8.1 and an authorized dashboard"],
    identity:
      "flashboard/identity.mjs: verify login and tenant membership on every request",
    undo: [
      ...names,
      modules,
      ...(opts.demo ? ["exclusive sample service and volume"] : []),
    ],
    test: "node --test flashboard/access.test.mjs",
    build:
      framework === "next"
        ? "npm run build"
        : "npm run build && node flashboard/build.mjs",
    start: opts.demo
      ? "flashboard run-app"
      : "Configure identity and server environment, then start your app.",
  };
  const approval = digest(JSON.stringify([root, layout.inputs, plan]));
  if (!opts.apply) {
    const confirm = [
      "add",
      target,
      ...(opts.dir ? ["--dir", opts.dir] : []),
      ...(opts.demo ? ["--demo", "--port", String(opts.port)] : []),
      "--apply",
      approval,
    ];
    return {
      ...plan,
      approval,
      ...(opts.diff ? { contents: files } : {}),
      ...(automatic && !collisions.length ? { confirm } : {}),
    };
  }
  if (!automatic) stop("MANUAL_INSTALL", plan.install);
  if (collisions.length)
    stop("FILE_CONFLICT", "Existing files will not be replaced.", {
      conflicts: collisions,
    });
  if (approval !== opts.apply)
    stop(
      "STALE_PLAN",
      "Inputs changed. Run add again and review the new digest.",
    );
  if (opts.demo) await portCheck(opts.port);
  await mkdir(dirname(store), { recursive: true, mode: 0o700 });
  await mkdir(store, { mode: 0o700 }).catch(() =>
    stop(
      "INSTALL_BUSY",
      "An installation already owns this project. Review undo before retrying.",
    ),
  );
  const r: Receipt = {
    root,
    target,
    framework,
    approval,
    port: opts.port,
    files: {},
    dirs: [],
    project: "",
    complete: false,
  };
  const save = async () => {
    await writeFile(record + ".tmp", JSON.stringify(r), { mode: 0o600 });
    await rename(record + ".tmp", record);
  };
  let stage = "dependency installation";
  try {
    await save();
    await writeFile(
      join(store, "package.json"),
      files["flashboard/package.json"],
    );
    await run(
      "npm",
      [
        "install",
        "--prefix",
        store,
        "--no-package-lock",
        "--ignore-scripts",
        "--no-bin-links",
        "--no-fund",
        "--no-audit",
        "--workspaces=false",
      ],
      store,
    );
    const deps = join(store, "node_modules");
    const dependencyHash = await tree(deps);
    if (opts.demo) {
      stage = "sample service";
      r.project = "flashboard-demo-" + randomBytes(12).toString("hex");
      await save();
      await createDemo(join(store, "demo"), false, {
        project: r.project,
        target,
        port: opts.port,
      });
      r.compose =
        (await hashFile(join(store, "demo/service/compose.yaml"))) ?? undefined;
      await save();
    }
    stage = "project files";
    if (
      (await inspect(root)).inputs !== layout.inputs ||
      (await conflicts(root, names, layout)).length
    )
      throw Error();
    for (const name of names) {
      let dir = "";
      for (const part of name.split("/").slice(0, -1)) {
        dir = dir ? dir + "/" + part : part;
        const path = join(root, dir);
        await checkPath(path);
        if (!(await stat(path))) {
          await mkdir(path);
          r.dirs.push(dir);
        }
      }
      const path = join(root, name);
      await checkPath(path);
      await writeFile(path, files[name], { flag: "wx" });
      r.files[name] = hashes[name];
      await save();
    }
    await checkPath(join(root, modules));
    if (await stat(join(root, modules))) throw Error();
    await rename(deps, join(root, modules));
    r.dependencies = dependencyHash;
    r.complete = true;
    await save();
    return {
      ...plan,
      action: "installed",
      next: [plan.test, plan.build, plan.start],
      url: opts.demo ? "http://127.0.0.1:" + opts.port + route : undefined,
    };
  } catch (error) {
    const result = await cleanup(r, store);
    stop(
      "ADD_FAILED",
      error instanceof Error &&
        "code" in error &&
        error.code === "DOCKER_UNAVAILABLE"
        ? "Check that docker info responds within 15 seconds and Docker Compose is available, then retry."
        : "Failed during " +
            stage +
            ". Review dependencies, Docker and file permissions.",
      result,
    );
  }
}
