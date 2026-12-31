import { stripTypeScriptTypes } from "node:module";
import { init, parse } from "es-module-lexer";
import { dirname, relative } from "node:path";

function source(file, text) {
  // Only read module syntax. Never import the project's code or its auth/DB configuration.
  const js = stripTypeScriptTypes(text, { mode: "transform" });
  const [imports, exports] = parse(js);
  return {
    file,
    js,
    imports: imports.map((x) => x.n),
    names: exports.map((x) => x.n),
  };
}

import { queryModule } from "./bindings.mjs";
export async function discover(read, exists, fail, query) {
  await init;
  const app = (await exists("app"))
    ? "app"
    : (await exists("src/app"))
      ? "src/app"
      : null;
  const pkg = JSON.parse((await read("package.json")) || "{}");
  const deps = { ...pkg.devDependencies, ...pkg.dependencies };
  if (!app || !deps.next || !deps.react || !deps.typescript)
    fail(
      "NEXT_REQUIRED",
      "Run in a TypeScript Next.js App Router package with React 18.3 or 19.",
    );
  const base = app === "src/app" ? "src/" : "";
  const candidates = [],
    modules = {};
  for (const path of [
    "lib/db",
    "lib/db/index",
    "lib/db/drizzle",
    "lib/prisma",
    "server/db",
    "db/index",
    "lib/db/queries",
    "lib/auth/org",
    "lib/api-utils",
    "lib/flashboard",
  ]) {
    const file = base + path + ".ts",
      text = await read(file);
    if (!text) continue;
    let mod;
    try {
      mod = source(file, text);
    } catch {
      fail(
        "MODULE_SYNTAX",
        "Cannot inspect " + file + ". Use plain TypeScript server modules.",
      );
    }
    modules[path] = mod;
    for (const name of mod.names.filter((n) =>
      ["db", "prisma", "getDb"].includes(n),
    )) {
      const driver = mod.imports.includes("drizzle-orm/postgres-js")
        ? "postgres-js"
        : mod.imports.includes("drizzle-orm/node-postgres")
          ? "node-postgres"
          : mod.imports.some(
                (i) => i === "@prisma/client" || i?.endsWith("/prisma/client"),
              )
            ? "prisma"
            : null;
      if (driver) candidates.push({ driver, file, name });
    }
  }
  const options = candidates.map((c) => c.file + "#" + c.name);
  const binding = modules["lib/flashboard"];
  if (binding && query)
    fail(
      "CONFLICT",
      "The existing lib/flashboard.ts binding takes precedence. Run plan without --query.",
    );
  function scoped() {
    return {
      app,
      id: "scoped",
      auth: query.file,
      db: { driver: "business", file: query.file, name: query.name },
      page: app + "/analytics",
      policy:
        "Review the same-module authorize() and the exact row scope before adding.",
    };
  }
  if (query?.guard && candidates.length !== 1) return scoped();
  if (binding) {
    if (!["model", "authorize"].every((n) => binding.names.includes(n)))
      fail(
        "BINDING_REQUIRED",
        "Export model and authorize from " + binding.file + ".",
        options,
      );
    if (binding.names.includes("load")) {
      if (binding.names.includes("execute"))
        fail(
          "BINDING_REQUIRED",
          "Choose load for existing business queries or execute for SQL.",
          options,
        );
      return {
        app,
        id: "host",
        auth: binding.file,
        db: { driver: "business", file: binding.file, name: "load" },
        page: app + "/analytics",
        policy: "host authorize(), model.scope and scoped query rows",
      };
    }
    if (binding.names.includes("execute"))
      return {
        app,
        id: "host",
        auth: binding.file,
        db: { driver: "custom", file: binding.file, name: "execute" },
        page: app + "/analytics",
        policy: "host authorize() and model.scope",
      };
  }
  if (candidates.length !== 1)
    fail(
      "DATABASE_BINDING_REQUIRED",
      "Expected one exported Drizzle or Prisma client. For a custom driver export model, authorize and execute in " +
        base +
        "lib/flashboard.ts.",
      options,
    );
  const db = candidates[0];
  if (binding)
    return {
      app,
      id: "host",
      auth: binding.file,
      db,
      page: app + "/analytics",
      policy: "host authorize() and model.scope",
    };
  const queries = modules["lib/db/queries"],
    guard = modules["lib/auth/org"],
    api = modules["lib/api-utils"];
  const folder = app + "/(dashboard)/dashboard",
    dashboard = (await exists(folder)) ? folder : app + "/dashboard";
  if (
    db.driver === "prisma" &&
    api?.names.includes("requireAuth") &&
    (await exists(dashboard + "/[slug]"))
  ) {
    const schema = await read("prisma/schema.prisma");
    if (
      schema &&
      /provider\s*=\s*"postgresql"/.test(schema) &&
      /model\s+Member\s*{[^}]*\bworkspaceId\s+String\b/.test(schema) &&
      /model\s+Member\s*{[^}]*\buserId\s+String\b/.test(schema) &&
      /model\s+Member\s*{[^}]*\brole\s+Role\b/.test(schema) &&
      /model\s+Workspace\s*{[^}]*\bslug\s+String\b/.test(schema) &&
      !/@map\s*\(/.test(schema) &&
      api.js.includes("getServerSession(")
    ) {
      return {
        app,
        id: "members",
        auth: api.file,
        db,
        page: dashboard + "/[slug]/analytics",
        policy: "current workspace OWNER or ADMIN, checked by member and slug",
      };
    }
  }
  if (db.driver !== "prisma") {
    const schema = await read(base + "lib/db/schema.ts");
    if (
      queries?.names.includes("getUser") &&
      queries.names.includes("getTeamForUser") &&
      schema &&
      ["activity_logs", "team_id", "user_id", "action"].every((n) =>
        new RegExp("['\\\"]" + n + "['\\\"]").test(schema),
      ) &&
      queries.js.includes("teamMembers") &&
      queries.js.includes("verifyToken(")
    ) {
      return {
        app,
        id: "activity",
        auth: queries.file,
        db,
        page: dashboard + "/analytics",
        policy: "current user AND verified team, own activity only",
      };
    }
    if (
      guard?.names.includes("requireOrgAccess") &&
      guard.js.includes("memberships") &&
      schema &&
      ["tickets", "org_id", "source_platform"].every((n) =>
        new RegExp("['\\\"]" + n + "['\\\"]").test(schema),
      )
    ) {
      return {
        app,
        id: "tickets",
        auth: guard.file,
        db,
        page: dashboard + "/service-report",
        policy: "current organization admin or owner",
      };
    }
  }
  if (query?.guard) return scoped();
  fail(
    "BINDING_REQUIRED",
    "Found the database. Export model and authorize() in " +
      base +
      "lib/flashboard.ts to bind your existing access check. No inferred tenant or login fallback.",
    options,
  );
}

function definition(id) {
  const [table, scope, field, label, title] = {
    activity: [
      "activity_logs",
      ["team_id", "user_id"],
      "action",
      "Action",
      "Your activity",
    ],
    members: ["Member", ["workspaceId"], "role", "Role", "Workspace members"],
    tickets: [
      "tickets",
      ["org_id"],
      "source_platform",
      "Channel",
      "Recorded tickets",
    ],
  }[id];
  return {
    dialect: "postgres",
    source: { schema: "public", table, columns: ["id", ...scope, field] },
    scope,
    grain: { kind: "rows", keys: ["id"] },
    dimensions: [{ field, label, type: "string", filterable: true }],
    metrics: [
      { id: "total", kind: "aggregate", op: "count", label: title },
      {
        id: "categories",
        kind: "aggregate",
        op: "count_distinct",
        field,
        label: label + "s",
      },
    ],
    charts: [
      { id: "volume", title, type: "metric", metric: "total" },
      {
        id: "categories",
        title: label + "s",
        type: "metric",
        metric: "categories",
      },
      {
        id: "breakdown",
        title: title + " by " + label.toLowerCase(),
        type: "bar",
        dimension: field,
        metric: "total",
      },
    ],
  };
}

function link(from, to) {
  const path = relative(dirname(from), to)
    .replaceAll("\\", "/")
    .replace(/\.tsx?$/, "");
  return path.startsWith(".") ? path : "./" + path;
}

export function render(profile, version) {
  const { app, id, auth, db, page } = profile;
  const pageFile = page + "/page.jsx",
    apiFile = app + "/api/flashboard/route.ts";
  const server = "flashboard/server.ts",
    view = "flashboard/Report.tsx";
  const client = db.name + (db.name === "getDb" ? "()" : "");
  const bySlug = id === "members";
  const access = {
    scoped: `import { authorize } from "${link(server, auth)}";`,
    activity: `import { getUser, getTeamForUser } from "${link(server, auth)}";
async function authorize() {
  const user = await getUser();
  if (!user) return null;
  const team = await getTeamForUser();
  if (!team?.teamMembers.some(m => m.userId === user.id && m.teamId === team.id)) return null;
  return { ${profile.query ? "teamId: team.id, userId" : "team_id: team.id, user_id"}: user.id };
}`,
    members: `import { requireAuth } from "${link(server, auth)}";
async function authorize(slug: string) {
  const [session, error] = await requireAuth();
  if (error || !session?.user.id || !slug) return null;
  const member = await ${client}.member.findFirst({
    where: { userId: session.user.id, workspace: { slug }, role: { in: ["OWNER", "ADMIN"] } },
    select: { workspaceId: true },
  });
  return member ? { workspaceId: member.workspaceId, viewerId: session.user.id } : null;
}`,
    tickets: `import { requireOrgAccess } from "${link(server, auth)}";
async function authorize() {
  const org = await requireOrgAccess(["owner", "admin"]);
  return org.ok ? { ${profile.query ? "orgId" : "org_id"}: org.orgId } : null;
}`,
    host: `import { model, authorize } from "${link(server, auth)}";`,
  }[id];
  const execute = {
    prisma: `${
      bySlug
        ? `// Prisma binds strings as text. Compare the PostgreSQL enum as text, too.
    text = text.replaceAll('"role" = ', '"role"::text = ');
    `
        : ""
    }return ${client}.$queryRawUnsafe<Record<string, unknown>[]>(text, ...values);`,
    "node-postgres": `return (await ${client}.$client.query(text, values)).rows;`,
    "postgres-js": `const params = values.map(value => {
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) return value;
      throw new Error("Unsupported query parameter");
    });
    const query = ${client}.$client.unsafe(text, params);
    const stop = () => query.cancel();
    signal.addEventListener("abort", stop, { once: true });
    try { return await query; } finally { signal.removeEventListener("abort", stop); }`,
  }[db.driver];
  const report = profile.query
    ? queryModule(
        profile.query,
        link(server, profile.query.file),
        (bySlug
          ? `import { ${db.name} } from "${link(server, db.file)}";\n`
          : "") + access,
        id === "scoped",
      )
    : db.driver === "business"
      ? `import "server-only";
import { createQueryDashboard } from "@flash_board/sdk";
import { model, authorize, load } from "${link(server, auth)}";
export const report = createQueryDashboard(model, { authorize, load, recheckAccess: true });
`
      : `import "server-only";
import { createDashboard } from "@flash_board/sdk";
import { ${db.name} } from "${link(server, db.file)}";
${id === "host" ? "" : 'import { model } from "./model";'}
${access}

export const report = createDashboard<string>(model, {
  authorize,
  recheckAccess: true,
  ${
    execute
      ? `async execute({ text, values, signal }) {
    signal.throwIfAborted();
    // Only the SDK compiler supplies text. All viewer values remain bound parameters.
    ${execute}
  },`
      : "execute,"
  }
});
`;
  return {
    "flashboard/.gitignore": "node_modules/\n",
    "flashboard/package.json":
      JSON.stringify(
        { private: true, dependencies: { "@flash_board/sdk": version } },
        null,
        2,
      ) + "\n",
    ...(profile.query
      ? {
          "flashboard/query.json":
            JSON.stringify({ reference: profile.query.reference }, null, 2) +
            "\n",
        }
      : id === "host"
        ? {}
        : {
            "flashboard/model.ts": `import type { DashboardModel } from "@flash_board/sdk";\nexport const model = ${JSON.stringify(definition(id), null, 2)} satisfies DashboardModel;\n`,
          }),
    [server]: report,
    [view]: `"use client";
import { Dashboard } from "@flash_board/sdk/react";
import "@flash_board/sdk/styles.css";
export { notifyViewerChange } from "@flash_board/sdk/react";
export default function Report({endpoint,viewerKey}:{endpoint:string;viewerKey:string}) {
  return <Dashboard title="Analytics" endpoint={endpoint} viewerKey={viewerKey} />;
}
`,
    [apiFile]: `import { report } from "${link(apiFile, server)}";
export const runtime = "nodejs";
export async function POST(request: Request) {
  ${bySlug ? 'const slugs = new URL(request.url).searchParams.getAll("workspace");\n  return report.handle(request, slugs.length === 1 ? slugs[0] : "");' : 'return report.handle(request, "");'}
}
`,
    [pageFile]: `import { randomUUID } from "node:crypto";
import Report from "${link(pageFile, view)}";
export const dynamic = "force-dynamic";
export default async function AnalyticsPage(${bySlug ? "{ params }" : ""}) {
  const endpoint = "/api/flashboard"${bySlug ? ' + "?workspace=" + encodeURIComponent((await params).slug)' : ""};
  return <main style={{ width: "100%", boxSizing: "border-box", minWidth: 0, padding: "24px" }}>
    <Report endpoint={endpoint} viewerKey={randomUUID()} />
  </main>;
}
`,
  };
}
