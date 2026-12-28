import { createHash } from "node:crypto";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { dirname, matchesGlob, join, resolve, relative } from "node:path";
import { parseArgs } from "node:util";
import { ApiError } from "@flash_board/client";
import { sampleDashboard } from "./demo.js";

import {
  scenarioFor,
  scenarioNames,
  scenarioDashboard,
  columnsFor,
  demoSummary,
} from "./add-scenarios.js";
export const targets = [
  "dashboard",
  "chart",
  "analytics-api",
  ...scenarioNames,
];
export const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
export function stop(
  code: string,
  message: string,
  details?: Record<string, unknown>,
): never {
  throw new ApiError(0, code, message, details);
}
export function parseAdd(argv: string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: {
        dir: { type: "string" },
        json: { type: "boolean" },
        diff: { type: "boolean" },
        interactive: { type: "boolean" },
        demo: { type: "boolean" },
        port: { type: "string" },
        apply: { type: "string" },
        "dry-run": { type: "boolean" },
      },
    });
    const target = positionals[0];
    if (
      (argv[0] === "run-app" &&
        (positionals.length || Object.keys(values).some((k) => k !== "dir"))) ||
      positionals.length > 1 ||
      (target && !targets.includes(target)) ||
      target === "" ||
      values.dir === "" ||
      (values.apply !== undefined && !/^[0-9a-f]{64}$/.test(values.apply)) ||
      (values.apply && (values["dry-run"] || values.diff)) ||
      (values.interactive && (values.json || values.apply || target)) ||
      (argv[0] === "undo" &&
        (target ||
          values.demo ||
          values.port ||
          values.interactive ||
          values.diff)) ||
      (values.port !== undefined &&
        (!values.demo ||
          !/^\d{4,5}$/.test(values.port) ||
          Number(values.port) < 1024 ||
          Number(values.port) > 65535))
    )
      throw new Error();
    return {
      target,
      ...values,
      undo: argv[0] === "undo",
      port: Number(values.port ?? (values.demo ? 3000 : 0)),
    };
  } catch {
    return stop(
      "USAGE_ERROR",
      "Use add [dashboard|chart|analytics-api|ai-usage|customer-analytics|revenue|tenant-dashboard] [--dir path] [--demo [--port 3000]] [--interactive | --json] [--diff] [--dry-run | --apply digest], or undo [--dir path] [--apply digest].",
    );
  }
}

export async function stat(path: string) {
  try {
    return await lstat(path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}
export async function checkPath(path: string) {
  let current = resolve(path);
  while (true) {
    if ((await stat(current))?.isSymbolicLink())
      stop(
        "UNSAFE_PATH",
        "Choose a real directory. Linked paths cannot be changed.",
      );
    const parent = resolve(current, "..");
    if (parent === current) return;
    current = parent;
  }
}
export async function projectRoot(dir = ".") {
  const base = process.cwd();
  const path = resolve(base, dir);
  // Check even an explicitly selected workspace before resolving its layout.
  const canonical = await realpath(path).catch(() =>
    stop("UNSUPPORTED_LAYOUT", "Choose an existing app directory with --dir."),
  );
  const parts = relative(base, path).split("/");
  let here = base;
  for (const part of parts) {
    here = join(here, part);
    if ((await stat(here))?.isSymbolicLink())
      stop("UNSAFE_PATH", "Choose the real app directory, not a link.");
  }
  if (!(await stat(canonical))?.isDirectory())
    stop("UNSUPPORTED_LAYOUT", "Choose a directory with --dir.");
  return canonical;
}
export async function inspect(root: string) {
  const exists = async (p: string) => {
    const file = join(root, p);
    await checkPath(file);
    return stat(file);
  };
  const pkg = await exists("package.json");
  const raw = pkg ? await readFile(join(root, "package.json"), "utf8") : "{}";
  let manifest;
  try {
    manifest = JSON.parse(raw);
    if (!manifest || typeof manifest !== "object") throw new Error();
  } catch {
    return stop(
      "UNSUPPORTED_LAYOUT",
      "Fix package.json before adding analytics.",
    );
  }
  const dependencies = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
  };
  const locks = [
    ["package-lock.json", "npm"],
    ["npm-shrinkwrap.json", "npm"],
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["bun.lock", "bun"],
    ["bun.lockb", "bun"],
  ];
  const found = [];
  for (const [file, type] of locks)
    if (await exists(file))
      found.push({
        file,
        type,
        hash: digest(await readFile(join(root, file))),
      });
  let lock = found.length > 1 ? "mixed" : (found[0]?.type ?? "none");
  // A workspace may share a lock with its siblings. Never install into it.
  if (!found.length) {
    for (
      let parent = dirname(root);
      parent !== dirname(parent);
      parent = dirname(parent)
    ) {
      const pkg = join(parent, "package.json");
      const label = await stat(pkg);
      if (!label?.isFile()) continue;
      let parentManifest;
      try {
        parentManifest = JSON.parse(await readFile(pkg, "utf8"));
      } catch {
        break;
      }
      const patterns =
        parentManifest?.workspaces?.packages ?? parentManifest?.workspaces;
      if (
        Array.isArray(patterns) &&
        patterns.some(
          (pattern) =>
            typeof pattern === "string" &&
            matchesGlob(relative(parent, root), pattern),
        )
      ) {
        for (const [file, type] of locks) {
          const location = join(parent, file);
          if ((await stat(location))?.isFile())
            found.push({ file, type, hash: digest(await readFile(location)) });
        }
        lock = found.length > 1 ? "mixed" : (found[0]?.type ?? "none");
      }
      break;
    }
  }
  const manager = String(manifest.packageManager ?? "").split("@")[0];
  const workspace = manifest.workspaces?.packages ?? manifest.workspaces;
  const pnpm = !!(await exists("pnpm-workspace.yaml"));
  const candidates: string[] = [];
  if (Array.isArray(workspace) || pnpm) {
    const patterns = Array.isArray(workspace)
      ? workspace
      : ["apps/*", "packages/*"];
    for (const pattern of patterns) {
      if (
        typeof pattern !== "string" ||
        !/^[\w-]+(?:\/[\w-]+)*(?:\/\*)?$/.test(pattern)
      )
        continue;
      const base = pattern.replace(/\/\*$/, "");
      if (!(await exists(base))?.isDirectory()) continue;
      const dirs = pattern.endsWith("*")
        ? (await readdir(join(root, base), { withFileTypes: true }))
            .filter((d) => d.isDirectory() && /^[\w-]+$/.test(d.name))
            .map((d) => base + "/" + d.name)
        : [base];
      for (const d of dirs)
        if ((await exists(d + "/package.json"))?.isFile()) candidates.push(d);
    }
  }
  const apps = [];
  if (dependencies.next) {
    for (const app of ["app", "src/app"])
      if ((await exists(app))?.isDirectory()) apps.push(app);
  }
  const vite = !!(
    dependencies.vite &&
    dependencies.react &&
    (await exists("index.html"))
  );
  const framework =
    workspace || pnpm || candidates.length
      ? "workspace"
      : apps.length > 1 || (apps.length && vite)
        ? "ambiguous"
        : apps.length
          ? "next"
          : vite
            ? "vite"
            : !dependencies.next &&
                !dependencies.react &&
                (await exists("index.html"))
              ? "web"
              : "unsupported";
  const app = apps[0] ?? "";
  const baseline: Record<string, string> = {};
  for (const file of [
    "index.html",
    "tsconfig.json",
    "jsconfig.json",
    ...["js", "ts", "mjs", "jsx", "tsx"].flatMap((ext) => [
      "next.config." + ext,
      "vite.config." + ext,
      ...(app ? [app + "/layout." + ext, app + "/page." + ext] : []),
    ]),
  ]) {
    if ((await exists(file))?.isFile())
      baseline[file] = digest(await readFile(join(root, file)));
  }
  const supported = framework === "next" || framework === "vite";
  const entries =
    framework === "next"
      ? [app + "/analytics/page.jsx", app + "/api/flashboard/route.js"]
      : framework === "vite"
        ? ["analytics.html", "flashboard/server.mjs"]
        : framework === "web"
          ? ["index.html", "POST /api/flashboard"]
          : apps;
  return {
    framework,
    app,
    entries,
    lock,
    inputs: digest(JSON.stringify({ raw, found, baseline })),
    candidates: [...new Set(candidates)].sort(),
    automatic: supported && lock === "npm" && (!manager || manager === "npm"),
    supported,
  };
}
export type Layout = Awaited<ReturnType<typeof inspect>>;
export async function templates(layout: Layout, target: string) {
  const files: Record<string, string> = {};
  const read = (name: string) =>
    readFile(new URL("../add/" + name, import.meta.url), "utf8");
  const prefix = "flashboard/";
  for (const name of [
    "identity.mjs",
    "handler.mjs",
    "access.test.mjs",
    "Analytics.jsx",
    "README.md",
  ])
    files[prefix + name] = await read(name);
  files[prefix + "authenticated-session.mjs"] = await read(
    "../templates/authenticated-session.mjs",
  );
  const scenario = scenarioFor(target);
  const definition = scenario
    ? scenarioDashboard(scenario, "activity")
    : sampleDashboard("orders");
  files[prefix + "definition.json"] =
    JSON.stringify(definition, null, 2) + "\n";
  files[prefix + "mode.mjs"] =
    `export const mode = ${JSON.stringify(scenario ? "dashboard" : target)};\nexport const title = ${JSON.stringify(scenario?.title ?? "Order revenue")};\n`;
  files[prefix + "README.md"] = files[prefix + "README.md"]
    .replace(
      "{{demo}}",
      scenario
        ? demoSummary(scenario)
        : "Sign in as Ada for $4,000, filter US for $2,600, then switch to Ben for $9,000.",
    )
    .replace(
      "{{dataset}}",
      scenario
        ? `The signed session requires tenant_id. Register these columns: ${columnsFor(scenario).join(", ")}. Use YYYY-MM-DD for day. Replace every activity datasetId with your registered dataset ID in definition.json and create the dashboard on your server. Configure its returned ID in FLASHBOARD_DASHBOARD_ID.`
        : "The orders example expects a tenant_id policy and a total chart returning revenue. Adapt the sample definition to your own registered dataset.",
    );
  files[prefix + "package.json"] =
    JSON.stringify(
      {
        name: "app-analytics",
        private: true,
        type: "module",
        dependencies: { "@flash_board/client": "0.8.1" },
      },
      null,
      2,
    ) + "\n";
  files[prefix + ".gitignore"] = "node_modules/\n";
  if (layout.framework === "next") {
    const [page, route] = layout.entries;
    const path = (file: string) =>
      "../".repeat(file.split("/").length - 1) + "flashboard/";
    files[page] =
      'import Analytics from "' +
      path(page) +
      'Analytics.jsx";\nexport default function AnalyticsPage() { return <Analytics />; }\n';
    files[route] =
      'import { handle } from "' +
      path(route) +
      'handler.mjs";\nexport const runtime = "nodejs";\nexport async function POST(request) { return handle(request); }\n';
  } else {
    for (const name of ["main.jsx", "server.mjs", "build.mjs"])
      files[prefix + name] = await read(name);
    files["analytics.html"] = await read("analytics.html");
  }
  return files;
}
