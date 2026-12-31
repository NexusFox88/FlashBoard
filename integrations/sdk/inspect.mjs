import { readdir } from "node:fs/promises";
import { bindingFor } from "./bindings.mjs";
import { parse } from "@babel/parser";

const ignored = new Set([
  "node_modules",
  "flashboard",
  "dist",
  "build",
  "coverage",
  "vendor",
  "out",
  "generated",
  "__tests__",
  "fixtures",
  "public",
  "storybook-static",
]);
const auth =
  /(?:session|membership|authoriz|authenticate|require(?:User|Org|Team|Member|Auth)|currentUser|getAuth$|getUser$|getTeamForUser|checkPermission)/i;
const query =
  /^(?:get|list|find|read|fetch|load|query|count|calculate|compute|aggregate|sum|report|search|select|stats|total|retrieve|group)(?:[A-Z_]|$)/;
const drivers = new Map([
  ["drizzle-orm", "drizzle"],
  ["@prisma/client", "prisma"],
  ["pg", "postgres"],
  ["postgres", "postgres"],
  ["kysely", "kysely"],
]);

// Signatures only. Never serialize defaults, literals, function bodies, SQL or imports.
function typeName(t) {
  if (!t) return;
  if (t.type === "TSTypeReference" && t.typeName.type === "Identifier")
    return t.typeName.name;
  if (t.type === "TSArrayType")
    return (typeName(t.elementType) ?? "unknown") + "[]";
  if (t.type.endsWith("Keyword")) return t.type.slice(2, -7).toLowerCase();
  return "structured";
}
function signature(p) {
  const arg = p.type === "AssignmentPattern" ? p.left : p;
  return {
    name:
      arg.type === "Identifier"
        ? arg.name
        : arg.type === "ObjectPattern"
          ? "object"
          : "argument",
    type: typeName(arg.typeAnnotation?.typeAnnotation),
    optional: !!arg.optional || p !== arg,
  };
}
function calls(root) {
  const todo = [root],
    operations = new Set();
  while (todo.length) {
    const n = todo.pop();
    if (
      n.type === "CallExpression" &&
      n.callee?.type === "MemberExpression" &&
      !n.callee.computed
    ) {
      const op = n.callee.property.name;
      if (
        [
          "insert",
          "save",
          "update",
          "upsert",
          "updateMany",
          "create",
          "createMany",
          "delete",
          "deleteMany",
          "executeRaw",
          "$executeRaw",
          "mutate",
        ].includes(op)
      )
        return null;
      if (
        [
          "findMany",
          "findFirst",
          "groupBy",
          "aggregate",
          "select",
          "findUnique",
          "count",
          "execute",
        ].includes(op)
      )
        operations.add(op);
    }
    for (const child of Object.values(n)) {
      if (Array.isArray(child)) {
        for (const item of child) if (item?.type) todo.push(item);
      } else if (child?.type) todo.push(child);
    }
  }
  return [...operations].sort();
}
function inspectModule(text, file, result) {
  const ast = parse(text, {
    sourceType: "unambiguous",
    plugins: [
      "typescript",
      ...(/x$/.test(file) ? ["jsx"] : []),
      "decorators-legacy",
    ],
  });
  if (ast.program.directives.some((d) => d.value.value === "use client"))
    return;
  const direct = new Set();
  const names = new Map(),
    exported = new Map();
  for (const node of ast.program.body) {
    if (node.type === "ImportDeclaration") {
      for (const [module, driver] of drivers)
        if (
          node.source.value === module ||
          node.source.value.startsWith(module + "/")
        )
          result.drivers.add(driver);
      if (/\/prisma\/client$/.test(node.source.value))
        result.drivers.add("prisma");
    }
    const exp =
      node.type === "ExportNamedDeclaration" ||
      node.type === "ExportDefaultDeclaration";
    if (exp && node.exportKind !== "type" && !node.source)
      for (const s of node.specifiers ?? [])
        if (
          s.type === "ExportSpecifier" &&
          s.exportKind !== "type" &&
          s.exported.name
        )
          exported.set(s.local.name, s.exported.name);
    const decl = exp ? node.declaration : node;
    if (!decl) continue;
    function add(name, fn) {
      if (
        node.type === "ExportNamedDeclaration" &&
        fn &&
        (decl.type === "FunctionDeclaration" || decl.kind === "const") &&
        fn.type !== "CallExpression"
      )
        direct.add(name);
      while (fn?.type === "CallExpression" && fn.arguments.length === 1)
        fn = fn.arguments[0];
      if (
        !name ||
        !fn?.body ||
        ![
          "ArrowFunctionExpression",
          "FunctionExpression",
          "FunctionDeclaration",
        ].includes(fn.type)
      )
        return;
      names.set(name, fn);
      if (exp)
        exported.set(
          name,
          node.type === "ExportDefaultDeclaration" ? "default" : name,
        );
    }
    if (decl.type === "FunctionDeclaration") add(decl.id?.name, decl);
    if (decl.type === "VariableDeclaration")
      for (const v of decl.declarations) add(v.id.name, v.init);
  }
  for (const [local, name] of exported) {
    const fn = names.get(local);
    if (!fn) continue;
    const operations = calls(fn.body);
    if (
      !operations ||
      /^(?:POST|DELETE|PUT|PATCH)$|^(?:create|delete|update|insert|upsert|save|send|revoke|notify|transfer|process|ingest|write|set|edit|remove|archive|handle)(?:[A-Z_]|$)/.test(
        local,
      )
    )
      continue;
    const candidate =
      auth.test(name) || auth.test(local)
        ? "authentication"
        : operations.length || query.test(name) || query.test(local)
          ? "queries"
          : null;
    if (!candidate) continue;

    if (
      candidate === "queries" &&
      direct.has(name) &&
      name === local &&
      !ast.program.directives.some((d) => d.value.value === "use server")
    ) {
      const guard = names.get("authorize");
      const binding = bindingFor(
        file,
        name,
        fn,
        !!guard &&
          direct.has("authorize") &&
          !guard.params.length &&
          !!calls(guard.body),
      );
      if (binding) result.bindings.push(binding);
    }
    result[candidate].push({
      name,
      file,
      operations,
      line: fn.loc.start.line,
      parameters: fn.params.map(signature),
      returns: typeName(fn.returnType?.typeAnnotation),
      async: fn.async,
    });
  }
}

export async function inspectProject(read, stat) {
  const pkg = JSON.parse((await read("package.json")) || "{}");
  const deps = { ...pkg.devDependencies, ...pkg.dependencies };
  const result = {
    framework: deps.next ? "nextjs" : deps.react ? "react" : "unknown",
    drivers: new Set(),
    authentication: [],
    queries: [],
    bindings: [],
    requiresReview: true,
    scanned: 0,
    truncated: false,
    skipped: [],
  };
  for (const [module, driver] of drivers)
    if (deps[module]) result.drivers.add(driver);
  const dirs = [""];
  let bytes = 0,
    visited = 0;
  scan: while (dirs.length) {
    const dir = dirs.shift();
    for (const entry of (
      await readdir(dir || ".", { withFileTypes: true })
    ).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
      const { name } = entry;
      if (++visited > 12000 || result.scanned >= 1500) {
        result.truncated = true;
        break scan;
      }
      if (name.startsWith(".") || ignored.has(name) || entry.isSymbolicLink())
        continue;
      const file = dir + name;
      if (entry.isDirectory()) {
        dirs.push(file + "/");
        continue;
      }
      if (
        !entry.isFile() ||
        !/\.[cm]?[jt]sx?$/.test(name) ||
        /\.(test|spec|d|config|stories)\.[^.]+$/.test(name)
      )
        continue;
      try {
        const size = (await stat(file)).size;
        if (size > 512 * 1024) {
          result.skipped.push(file);
          continue;
        }
        bytes += size;
        if (bytes > 16 * 1024 * 1024) {
          result.truncated = true;
          break scan;
        }
        inspectModule(await read(file), file, result);
        result.scanned++;
      } catch {
        result.skipped.push(file);
      }
    }
  }
  for (const list of [result.queries, result.authentication]) {
    list.sort(
      (a, b) =>
        Number(!!b.operations.length) - Number(!!a.operations.length) ||
        Number(query.test(b.name)) - Number(query.test(a.name)) ||
        Number(b.async) - Number(a.async),
    );
    if (list.length > 200) {
      list.length = 200;
      result.truncated = true;
    }
  }
  return {
    ...result,
    drivers: [...result.drivers].sort(),
    next: result.bindings.length
      ? "Review bindings, scope and row identity with plan --query file.ts#export --diff before add --expect."
      : "Review membership, row scope and return types. Bind model, authorize and load in lib/flashboard.ts before plan for custom queries.",
  };
}
