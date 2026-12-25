import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ApiError, type FlashboardClient } from "@flash_board/client";
import {
  calculationReferences,
  datasetInputSchema,
  semanticViewInputSchema,
  dashboardInputSchema,
  type AssetKind,
  type SemanticViewInput,
  type DashboardInput,
  type DatasetInput,
} from "@flash_board/schema";

const label = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const asset = /^(dataset|semanticView|dashboard)\.[a-z0-9][a-z0-9_-]{0,79}$/;
const binding = z
  .object({
    id: z.string().min(1).max(128),
    version: z.number().int().positive(),
  })
  .strict();
const mapSchema = z
  .object({
    format: z.literal(1),
    connections: z.record(
      z.string().regex(/^connection\.[a-z0-9][a-z0-9_-]{0,79}$/),
      z.string().min(1).max(128),
    ),
    assets: z.record(z.string().regex(asset), binding),
  })
  .strict();
type Manifest = z.infer<typeof mapSchema>;
type Files = Map<string, string>;
function stop(code: string, file: string, path: string, hint: string): never {
  throw new ApiError(0, code, "Check the analytics project.", {
    file,
    path,
    hint,
  });
}
export function encode(value: unknown): string {
  return (
    JSON.stringify(
      value,
      (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, v[k]]),
            )
          : v,
      2,
    ) + "\n"
  );
}
function safe(file: string, text: string) {
  if (
    /(?:[a-z][\w+.-]*:\/\/[^\s"']+:[^\s"']+@|-----BEGIN [\w ]*PRIVATE KEY-----|bearer\s+[a-z0-9._-]+|(?:password|api[_-]?key|access[_-]?token|admin[_-]?token|secret|connectionString)["']?\s*[:=]\s*["']?\S+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/i.test(
      text,
    )
  )
    stop(
      "PRIVATE_INPUT",
      file,
      "$",
      "Remove credentials and supply them outside the project.",
    );
}
function parse(files: Files, file: string): unknown {
  const text =
    files.get(file) ??
    stop("MISSING_REFERENCE", file, "$", "Restore this file.");
  safe(file, text);
  try {
    const result: unknown = JSON.parse(text);

    return result;
  } catch {
    return stop(
      "INVALID_JSON",
      file,
      "$",
      "Use a JSON object without comments.",
    );
  }
}
function slug(name: string) {
  const text = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return label.test(text)
    ? text
    : "id-" + createHash("sha256").update(name).digest("hex").slice(0, 24);
}
export function envFile(env: string) {
  if (!label.test(env))
    stop(
      "INVALID_ENVIRONMENT",
      "map",
      "$",
      "Use a lowercase environment name.",
    );
  return "map." + env + ".json";
}
export async function readProject(root: string, create = false) {
  const files: Files = new Map();
  if (create) await mkdir(root, { recursive: true, mode: 0o700 });
  const info = await lstat(root).catch(() => undefined);
  if (!info?.isDirectory())
    stop("INVALID_PROJECT", "analytics", "$", "Use a real directory.");
  for (const name of (await readdir(root)).sort()) {
    if (
      name !== "acceptance.json" &&
      !/^(?:map\.[a-z0-9][a-z0-9_-]{0,79}\.json|(?:dataset|semanticView|dashboard)\.[a-z0-9][a-z0-9_-]{0,79}\.json|dataset\.[a-z0-9][a-z0-9_-]{0,79}\.sql)$/.test(
        name,
      )
    ) {
      if (name.endsWith(".json") || name.endsWith(".sql"))
        stop(
          "INVALID_FILE",
          "analytics",
          "$",
          "Use kind.logical-name.json or dataset.logical-name.sql.",
        );
      continue;
    }
    const file = join(root, name),
      info = await lstat(file);
    if (!info.isFile() || info.size > 1024 * 1024)
      stop("INVALID_FILE", name, "$", "Use regular files up to 1 MiB.");
    const text = await readFile(file, "utf8");
    safe(name, text);
    files.set(name, text);
  }
  return files;
}
export function manifest(files: Files, name: string) {
  const result = mapSchema.safeParse(parse(files, name));
  if (!result.success)
    stop(
      "INVALID_MAPPING",
      name,
      "$",
      "Restore the mapping from a clean pull.",
    );
  return result.data;
}
function invalid(file: string, path: (string | number | symbol)[]): never {
  const parts = path.map((k) => String(k));
  return stop(
    parts.includes("drilldown") ? "INVALID_DRILL" : "INVALID_DEFINITION",
    file,
    parts.join(".") || "$",
    "Check the saved definition against its input schema.",
  );
}
function distinct(file: string, path: string, items: string[]) {
  if (new Set(items).size !== items.length)
    stop("DUPLICATE_NAME", file, path, "Give every item a unique name.");
}
function checkGraph(graph: Map<string, Set<string>>, file?: string) {
  const seen = new Set<string>(),
    active = new Set<string>();
  function visit(key: string) {
    if (active.has(key))
      stop(
        "DEPENDENCY_CYCLE",
        file ?? key + ".json",
        file ? "metrics" : "relationships",
        "Remove the circular dependency.",
      );
    if (seen.has(key)) return;
    active.add(key);
    for (const dep of graph.get(key) ?? []) {
      if (!graph.has(dep))
        stop(
          "MISSING_REFERENCE",
          file ?? key + ".json",
          file ? "metrics" : "relationships",
          "Restore or correct the referenced definition.",
        );
      visit(dep);
    }
    active.delete(key);
    seen.add(key);
  }
  for (const key of graph.keys()) visit(key);
}
export function validate(files: Files) {
  const deps = new Map<string, Set<string>>();
  const datasets = new Map<string, DatasetInput>(),
    views = new Map<string, SemanticViewInput>(),
    boards = new Map<string, DashboardInput>();
  const sqlFiles = new Set<string>();
  const maps = [...files.keys()]
    .filter((f) => f.startsWith("map."))
    .map((f) => manifest(files, f));
  for (const file of [...files.keys()].sort()) {
    if (
      file === "acceptance.json" ||
      !file.endsWith(".json") ||
      file.startsWith("map.")
    )
      continue;
    const key = file.slice(0, -5);
    const raw = parse(files, file);
    safe(file, encode(raw));
    deps.set(key, new Set());
    if (key.startsWith("dataset.")) {
      const query = z
        .object({ sql: z.object({ file: z.string() }).passthrough() })
        .safeParse(raw);
      if (
        raw &&
        typeof raw === "object" &&
        "sql" in raw &&
        (!query.success || "text" in query.data.sql)
      )
        stop(
          "INVALID_DEFINITION",
          file,
          "sql.file",
          "Reference the matching SQL file instead of inline text.",
        );
      if (query.success) {
        const sql = key + ".sql";
        if (query.data.sql.file !== sql || !files.has(sql))
          stop(
            "MISSING_REFERENCE",
            file,
            "sql.file",
            "Restore the matching dataset SQL file.",
          );
        sqlFiles.add(sql);
        const { file: _, ...options } = query.data.sql;
        Object.assign(raw as object, {
          sql: { ...options, text: files.get(sql) },
        });
      }
      const ds = datasetInputSchema.safeParse(raw);
      if (!ds.success) invalid(file, ds.error.issues[0]!.path);
      if ("validation" in ds.data && ds.data.validation)
        stop(
          "PRIVATE_INPUT",
          file,
          "validation",
          "Supply validation identities separately.",
        );
      if (
        !maps.length ||
        maps.some((m) => !Object.hasOwn(m.connections, ds.data.connectionId))
      )
        stop(
          "MISSING_REFERENCE",
          file,
          "connectionId",
          "Map the connection in each target environment.",
        );
      datasets.set(key, ds.data);
    } else if (key.startsWith("semanticView.")) {
      const view = semanticViewInputSchema.safeParse(raw);
      if (!view.success) invalid(file, view.error.issues[0]!.path);
      views.set(key, view.data);
    } else {
      const board = dashboardInputSchema.safeParse(raw);
      if (!board.success) invalid(file, board.error.issues[0]!.path);
      boards.set(key, board.data);
    }
  }
  for (const file of files.keys())
    if (file.endsWith(".sql") && !sqlFiles.has(file))
      stop(
        "UNUSED_SQL",
        file,
        "$",
        "Restore its dataset definition or move this file out of the project.",
      );
  for (const group of [datasets, views, boards]) {
    const names = new Set<string>();
    for (const [key, v] of group) {
      const name = "name" in v ? v.name : v.title;
      if (names.has(name))
        stop(
          "DUPLICATE_NAME",
          key + ".json",
          "name",
          "Use distinct display names within a resource type.",
        );
      names.add(name);
    }
  }
  for (const [key, v] of views) {
    const file = key + ".json";
    const ds =
      datasets.get(v.datasetId) ??
      stop(
        "MISSING_REFERENCE",
        file,
        "datasetId",
        "Restore the dataset or change datasetId.",
      );
    for (const [path, fields] of [
      ["grain.keys", v.grain.keys],
      ["dimensions", v.dimensions.map((d) => d.field)],
      ["time.field", v.time ? [v.time.field] : []],
    ] as const) {
      if (fields.some((f) => !ds.columns.includes(f)))
        stop("MISSING_REFERENCE", file, path, "Use a declared dataset column.");
    }
    const links = deps.get(key)!;
    links.add(v.datasetId);
    for (const r of v.relationships ?? []) {
      if (!views.has(r.targetViewId))
        stop(
          "MISSING_REFERENCE",
          file,
          "relationships.targetViewId",
          "Use an existing semantic view.",
        );
      links.add(r.targetViewId);
    }
    distinct(
      file,
      "metrics",
      v.metrics.map((m) => m.id),
    );
    distinct(
      file,
      "dimensions",
      v.dimensions.map((d) => d.field),
    );
    const metrics = new Map<string, Set<string>>();
    for (const m of v.metrics) {
      if (m.kind === "aggregate" && m.field && !ds.columns.includes(m.field))
        stop(
          "MISSING_REFERENCE",
          file,
          "metrics.field",
          "Use an exposed dataset column.",
        );
      metrics.set(
        m.id,
        new Set(
          m.kind === "ratio"
            ? [m.numerator, m.denominator]
            : m.kind === "calculation"
              ? calculationReferences(m)
              : [],
        ),
      );
    }
    checkGraph(metrics, file);
  }
  for (const [key, b] of boards) {
    const file = key + ".json",
      links = deps.get(key)!;
    for (const [i, c] of b.charts.entries()) {
      const path = "charts." + i + ".",
        q = c.query;
      const ds =
        datasets.get(q.datasetId) ??
        stop(
          "MISSING_REFERENCE",
          file,
          path + "query.datasetId",
          "Use an existing dataset.",
        );
      links.add(q.datasetId);
      let fields = ds.columns;
      if (q.semantic) {
        const v = views.get(q.semantic.viewId);
        if (
          !v ||
          v.datasetId !== q.datasetId ||
          q.semantic.metrics.some((id) => !v.metrics.some((m) => m.id === id))
        )
          stop(
            "MISSING_REFERENCE",
            file,
            path + "query.semantic",
            "Check the view, dataset and selected metrics.",
          );
        links.add(q.semantic.viewId);
        fields = [
          ...v.dimensions.map((d) => d.field),
          ...(q.semantic.relatedDimensions ?? []).map((r) => r.as),
        ];
      }
      if (
        c.drilldown?.dimensions.some((d) => !fields.includes(d)) ||
        c.drilldown?.details?.columns.some(
          (d) => !ds.columns.includes(d) && !fields.includes(d),
        )
      )
        stop(
          "INVALID_DRILL",
          file,
          path + "drilldown",
          "Use declared drill dimensions and detail fields.",
        );
    }
    const scope = b.permissions?.analytics;
    const allowed = scope && views.get(scope.viewId);
    if (
      scope &&
      (!allowed ||
        !links.has(scope.viewId) ||
        scope.metrics.some((id) => !allowed.metrics.some((m) => m.id === id)) ||
        scope.dimensions.some(
          (field) => !allowed.dimensions.some((d) => d.field === field),
        ) ||
        scope.filters.some(
          (field) =>
            !allowed.dimensions.some(
              (d) => d.field === field && d.filterable !== false,
            ),
        ) ||
        scope.grains.some((grain) => !allowed.time?.grains.includes(grain)))
    )
      stop(
        "MISSING_REFERENCE",
        file,
        "permissions.analytics",
        "Check the granted view, metrics, dimensions, filters and time grains.",
      );
  }
  checkGraph(deps);
  return { deps, datasets, views, boards };
}
export async function validateProject(root = "analytics") {
  const { deps } = validate(await readProject(root));
  if (!deps.size)
    stop(
      "EMPTY_PROJECT",
      "analytics",
      "$",
      "Pull an environment before validation.",
    );
  return { valid: true, databaseChecked: false, assets: deps.size };
}

// Read immutable revisions, keeping server IDs only in the environment map.
async function remote(client: FlashboardClient, mapName: string) {
  const map: Manifest = { format: 1, connections: {}, assets: {} };
  const files: Files = new Map(),
    ids = new Map<string, string>();
  function add(kind: AssetKind | "connection", id: string, name: string) {
    const key = kind + "." + slug(name);
    if (Object.hasOwn(map.assets, key) || Object.hasOwn(map.connections, key))
      stop(
        "DUPLICATE_NAME",
        mapName,
        kind,
        "Give the remote resources distinct logical names.",
      );
    ids.set(kind + ":" + id, key);
    return key;
  }
  const ref = (kind: AssetKind | "connection", id: string) =>
    ids.get(kind + ":" + id) ??
    stop(
      "MISSING_REFERENCE",
      mapName,
      kind,
      "Pull with access to all referenced assets.",
    );
  for (const c of await client.listConnections())
    map.connections[add("connection", c.id, c.name)] = c.id;
  const resources = [
    ...(await client.listDatasets()).map((x) => ["dataset", x.id] as const),
    ...(await client.listSemanticViews()).map(
      (x) => ["semanticView", x.id] as const,
    ),
    ...(await client.listDashboards()).map((x) => ["dashboard", x.id] as const),
  ];
  const entries = [];
  for (const [kind, id] of resources) {
    const { version } = await client.getAssetRevision(kind, id);
    const snap = await client.getAssetSnapshot(kind, id, version);
    const def =
      snap.definition ??
      stop("REMOTE_CHANGED", mapName, kind, "Refresh after concurrent edits.");
    const key = add(kind, id, "title" in def ? def.title : def.name);
    map.assets[key] = { id, version };
    entries.push({ key, def });
  }
  for (const { key, def } of entries) {
    const { id: _, ...rest } = def;
    let normalized: unknown;
    if ("connectionId" in rest) {
      const connectionId = ref("connection", rest.connectionId);
      if (rest.sql) {
        const file = key + ".sql";
        const { text, ...options } = rest.sql;
        files.set(file, text);
        normalized = {
          name: rest.name,
          connectionId,
          columns: rest.columns,
          sql: { ...options, file },
        };
      } else normalized = { ...rest, connectionId };
    } else if ("charts" in rest) {
      const { createdAt, updatedAt, ...board } = rest;
      for (const { query } of board.charts) {
        query.datasetId = ref("dataset", query.datasetId);
        if (query.semantic)
          query.semantic.viewId = ref("semanticView", query.semantic.viewId);
      }
      const scope = board.permissions?.analytics;
      if (scope) scope.viewId = ref("semanticView", scope.viewId);
      normalized = board;
    } else {
      rest.datasetId = ref("dataset", rest.datasetId);
      for (const relation of rest.relationships ?? [])
        relation.targetViewId = ref("semanticView", relation.targetViewId);
      normalized = rest;
    }
    files.set(key + ".json", encode(normalized));
  }
  files.set(mapName, encode(map));
  for (const [name, text] of files) safe(name, text);
  validate(files);
  return { files, map };
}
export async function pullProject(
  client: FlashboardClient,
  env: string,
  root = "analytics",
) {
  const name = envFile(env),
    { files, map } = await remote(client, name);
  const existing = await readProject(root, true);
  if (!Object.keys(map.assets).length)
    stop("EMPTY_PROJECT", name, "assets", "Create a dataset before pulling.");
  for (const file of existing.keys())
    if (file.startsWith("map.")) manifest(existing, file);
  // Preflight the whole set. Never rewrite an existing file, even if it changed during the pull.
  for (const [file, text] of existing) {
    if (
      file === "acceptance.json" ||
      (file.startsWith("map.") && file !== name)
    )
      continue;
    if (files.get(file) !== text)
      stop(
        "LOCAL_CHANGES",
        file,
        "$",
        "Pull into a fresh directory and compare before replacing files.",
      );
  }
  if ([...existing.keys()].some((file) => file !== "acceptance.json")) {
    for (const file of files.keys()) {
      if (file !== name && !existing.has(file))
        stop(
          "LOCAL_CHANGES",
          file,
          "$",
          "Review the missing file in a fresh pull first.",
        );
    }
  }
  let created = 0;
  for (const [file, text] of files) {
    if (existing.has(file)) continue;
    await writeFile(join(root, file), text, { mode: 0o600, flag: "wx" });
    created++;
  }
  return { environment: env, assets: Object.keys(map.assets).length, created };
}
export async function planProject(
  client: FlashboardClient,
  env: string,
  root = "analytics",
) {
  return inspectChanges(client, env, await readProject(root));
}
export async function inspectChanges(
  client: FlashboardClient,
  env: string,
  local: Files,
) {
  const name = envFile(env),
    base = manifest(local, name);
  const { deps: graph } = validate(local);
  const { files, map } = await remote(client, name);
  if (
    encode(base.connections) !== encode(map.connections) ||
    Object.entries(base.assets).some(([key, v]) => map.assets[key]?.id !== v.id)
  )
    stop(
      "ENVIRONMENT_MISMATCH",
      name,
      "assets",
      "Check the target environment and review a clean pull.",
    );
  if (encode(base) !== encode(map))
    stop(
      "REMOTE_CHANGED",
      name,
      "assets",
      "Review remote changes before creating a new plan.",
    );
  const keys = [...graph.keys()].sort();
  const added = keys.filter((key) => !Object.hasOwn(map.assets, key));
  const modified = keys.filter(
    (key) =>
      Object.hasOwn(map.assets, key) &&
      (encode(parse(local, key + ".json")) !== files.get(key + ".json") ||
        local.get(key + ".sql") !== files.get(key + ".sql")),
  );
  const proposedDeletes = Object.keys(map.assets)
    .filter((key) => !graph.has(key))
    .sort();
  const changed = new Set([...modified, ...added]);
  const affected = new Set<string>();
  let previous;
  do {
    previous = affected.size;
    for (const [key, refs] of graph)
      if (
        !changed.has(key) &&
        [...refs].some((ref) => changed.has(ref) || affected.has(ref))
      )
        affected.add(key);
  } while (previous !== affected.size);
  return {
    environment: env,
    added,
    modified,
    affected: [...affected].sort(),
    proposedDeletes,
    readOnly: true,
    databaseChecked: false,
  };
}
