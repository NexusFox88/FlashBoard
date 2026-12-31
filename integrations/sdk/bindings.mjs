// Match a small, reviewable subset of Babel's AST. Do not execute project code.
const scopes = new Set([
  "userId",
  "teamId",
  "orgId",
  "tenantId",
  "workspaceId",
  "organizationId",
  "accountId",
]);
const categories = new Set([
  "status",
  "region",
  "action",
  "channel",
  "category",
  "role",
  "kind",
  "stage",
  "sourcePlatform",
  "type",
  "model",
]);
const identifier = (n, name) => n?.type === "Identifier" && n.name === name;
function object(node) {
  if (node?.type !== "ObjectExpression") return;
  const fields = new Map();
  for (const p of node.properties) {
    if (
      p.type !== "ObjectProperty" ||
      p.computed ||
      p.key.type !== "Identifier" ||
      fields.has(p.key.name)
    )
      return;
    fields.set(p.key.name, p.value);
  }
  return fields;
}
function method(node, name, arity = 1) {
  return (
    node?.type === "CallExpression" &&
    node.arguments.length === arity &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    identifier(node.callee.property, name)
  );
}
function projection(expr, scope) {
  if (method(expr, "findMany")) {
    const options = object(expr.arguments[0]);
    const where = object(options?.get("where"));
    const select = object(options?.get("select"));
    if (
      !identifier(options?.get("take"), "limit") ||
      !scope.every((k) => identifier(where?.get(k), k)) ||
      !select ||
      [...select.values()].some(
        (n) => n.type !== "BooleanLiteral" || !n.value,
      ) ||
      [...options.keys()].some((k) => !["where", "select", "take"].includes(k))
    )
      return;
    return [...select.keys()];
  }
  if (!method(expr, "limit") || !identifier(expr.arguments[0], "limit")) return;
  const where = expr.callee.object;
  if (!method(where, "where")) return;
  const from = where.callee.object;
  if (!method(from, "from") || from.arguments[0].type !== "Identifier") return;
  const column = (n, k) =>
    n?.type === "MemberExpression" &&
    !n.computed &&
    identifier(n.object, from.arguments[0].name) &&
    identifier(n.property, k);
  const predicate = where.arguments[0];
  const conditions =
    predicate.type === "CallExpression" && identifier(predicate.callee, "and")
      ? predicate.arguments
      : [predicate];
  if (
    !scope.every((k) =>
      conditions.some(
        (n) =>
          n.type === "CallExpression" &&
          identifier(n.callee, "eq") &&
          n.arguments.length === 2 &&
          column(n.arguments[0], k) &&
          identifier(n.arguments[1], k),
      ),
    )
  )
    return;
  const select = from.callee.object;
  if (!method(select, "select")) return;
  const fields = object(select.arguments[0]);
  if (fields && [...fields].every(([k, v]) => column(v, k)))
    return [...fields.keys()];
}

export function bindingFor(file, name, fn, guard) {
  if (
    !/^(?:[\w-]+\/)*[\w-]+\.ts$/.test(file) ||
    !/^(get|list|read|load|fetch|find|query)[A-Z_]\w*$/.test(name) ||
    fn.generator ||
    fn.typeParameters
  )
    return;
  const first = fn.params[0];
  const named = fn.params.length === 1 && first.type === "ObjectPattern";
  let params = fn.params;
  if (named) {
    const declaration = first.typeAnnotation?.typeAnnotation;
    if (first.optional || declaration?.type !== "TSTypeLiteral") return;
    if (
      first.properties.some(
        (p) =>
          p.type !== "ObjectProperty" ||
          !p.shorthand ||
          !identifier(p.value, p.key.name),
      )
    )
      return;
    if (
      declaration.members.length !== first.properties.length ||
      declaration.members.some(
        (p) =>
          p.type !== "TSPropertySignature" ||
          p.computed ||
          p.optional ||
          p.key.type !== "Identifier" ||
          !first.properties.some((v) => identifier(v.key, p.key.name)),
      )
    )
      return;
    params = declaration.members.map((p) => ({
      name: p.key.name,
      typeAnnotation: p.typeAnnotation,
    }));
  } else if (params.some((p) => p.type !== "Identifier" || p.optional)) return;
  const args = params.map((p) => p.name);
  if (new Set(args).size !== args.length) return;
  const scope = args.filter((k) => k !== "limit");
  if (
    !args.includes("limit") ||
    !scope.length ||
    !scope.every((k) => scopes.has(k))
  )
    return;
  const types = params.map((p) => p.typeAnnotation?.typeAnnotation?.type);
  if (
    types[args.indexOf("limit")] !== "TSNumberKeyword" ||
    !types.every((t) => ["TSStringKeyword", "TSNumberKeyword"].includes(t))
  )
    return;
  let expr = fn.body;
  if (expr.type === "BlockStatement") {
    if (expr.body.length !== 1 || expr.body[0].type !== "ReturnStatement")
      return;
    expr = expr.body[0].argument;
  }
  if (expr?.type === "AwaitExpression") expr = expr.argument;
  const fields = projection(expr, scope);
  if (!fields || !["id", ...scope].every((k) => fields.includes(k))) return;
  const dimensions = fields.filter((k) => categories.has(k));
  if (dimensions.length !== 1) return;
  const typesByKey = Object.fromEntries(
    args.map((k, i) => [
      k,
      types[i] === "TSNumberKeyword" ? "number" : "string",
    ]),
  );
  return {
    reference: file + "#" + name,
    file,
    name,
    args,
    named,
    scope,
    types: typesByKey,
    dimension: dimensions[0],
    guard,
  };
}

export function selectBinding(inspection, ref, fail) {
  if (ref === "auto" && (inspection.truncated || inspection.skipped.length))
    fail(
      "INCOMPLETE_SCAN",
      "Some files could not be inspected. Review inspect --json and select an explicit file.ts#export.",
    );
  const candidates = inspection.bindings.filter(
    (b) => ref === "auto" || b.reference === ref,
  );
  if (candidates.length !== 1)
    fail(
      candidates.length ? "AMBIGUOUS_QUERY" : "QUERY_REQUIRED",
      candidates.length
        ? "Select one query with --query file.ts#export."
        : "Expected a scoped Drizzle select or Prisma findMany with typed IDs, limit, id and one category. Otherwise bind model, authorize and load in lib/flashboard.ts.",
      inspection.bindings.map((b) => b.reference),
    );
  return candidates[0];
}

export function checkScope(profile, query, fail) {
  const required = {
    activity: ["teamId", "userId"],
    members: ["workspaceId"],
    tickets: ["orgId"],
    scoped: query.scope,
  }[profile.id];
  if (
    !required ||
    required.length !== query.scope.length ||
    !required.every((k) => query.scope.includes(k))
  )
    fail(
      "SCOPE_MISMATCH",
      "Use the exact access scope for this host or bind the query in lib/flashboard.ts.",
    );
}

export function queryModule(q, path, access, scoped) {
  const inputs = q.args
    .map((k) => (k === "limit" ? k : (q.named ? k + ": " : "") + "scope." + k))
    .join(", ");
  const label = q.dimension[0].toUpperCase() + q.dimension.slice(1);
  return `import "server-only";
import { createQueryDashboard } from "@flash_board/sdk";
import { ${q.name} as readRows } from "${path}";
${access}

type Row = Awaited<ReturnType<typeof readRows>>[number];
export const report = createQueryDashboard<string, Row>({
  scope: ${JSON.stringify(q.scope)},
  key: ["id"],
  dimensions: [{ field: "${q.dimension}", type: "string", filterable: true }],
  metrics: {
    total: rows => rows.length,
    categories: rows => new Set(rows.map(row => row.${q.dimension})).size,
  },
  charts: [
    { id: "volume", title: "Records", type: "metric", metric: "total" },
    { id: "categories", title: "Distinct ${label}", type: "metric", metric: "categories" },
    { id: "breakdown", title: "Records by ${q.dimension}", type: "bar", dimension: "${q.dimension}", metric: "total" },
  ],
}, {
  ${
    scoped
      ? `async authorize() {
    const grant = await authorize();
    return grant && Object.keys(grant).length === ${q.scope.length} && ${q.scope.map((k) => `Object.hasOwn(grant, "${k}")`).join(" && ")} ? grant : null;
  },`
      : "authorize,"
  }
  recheckAccess: true,
  async load({ scope, limit }) {
    if (${q.scope.map((k) => `typeof scope.${k} !== "${q.types[k]}"`).join(" || ")}) throw Error("Invalid access scope");
    return readRows(${q.named ? "{ " + inputs + " }" : inputs});
  },
});
`;
}
