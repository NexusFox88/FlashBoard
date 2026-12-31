import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  rm,
  writeFile,
  readFile,
  symlink,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createDashboard } from "@flash_board/sdk";

const cli = fileURLToPath(
  new URL("cli.js", import.meta.resolve("@flash_board/sdk")),
);
async function project(t) {
  const cwd = await mkdtemp(join(tmpdir(), "sdk-add-"));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  async function put(file, value) {
    await mkdir(dirname(join(cwd, file)), { recursive: true });
    await writeFile(join(cwd, file), value, { mode: 0o700 });
  }
  await put(
    "package.json",
    JSON.stringify({
      dependencies: { next: "15", react: "19", typescript: "5" },
    }),
  );
  await put("app/layout.tsx", "export default function Layout(){}");
  await put(
    "lib/db/drizzle.ts",
    `import {drizzle} from "drizzle-orm/postgres-js";
  throw Error("Do not execute project modules");
  export const db = drizzle("do-not-print-this");`,
  );
  await put(
    "lib/db/schema.ts",
    `const columns=["activity_logs","team_id","user_id","action"]`,
  );
  await put(
    "lib/db/queries.ts",
    `export function getUser(){return verifyToken()}
    export function getTeamForUser(){return {teamMembers: []}}`,
  );
  // Keep filesystem tests offline. The workflow separately runs the packed SDK and browser.
  await put(
    "bin/npm",
    `#!/bin/sh
set -eu
mkdir -p node_modules/@flash_board/sdk/dist
touch node_modules/@flash_board/sdk/dist/index.js
`,
  );
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args, "--json"], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, PATH: join(cwd, "bin") + ":" + process.env.PATH },
    });
    assert.doesNotMatch(result.stdout + result.stderr, /do-not-print-this/);
    const body = JSON.parse(result.stdout);
    assert.equal(result.status, body.error ? 1 : 0);
    return body;
  };
  return { cwd, put, run };
}
test("one plan, repeat install, restore on checkout and safely undo", async (t) => {
  const { cwd, put, run } = await project(t);
  const first = run("plan", "--diff");
  assert.equal(first.profile.id, "activity");
  assert.equal(first.url, "/dashboard/analytics");
  assert.match(
    first.generated["flashboard/server.ts"],
    /team_id: team.id, user_id: user.id/,
  );
  const model = JSON.parse(
    first.generated["flashboard/model.ts"]
      .split("model = ")[1]
      .split(" satisfies")[0],
  );
  const report = createDashboard(model, {
    authorize: () => null,
    execute: async () => assert.fail(),
  });
  await assert.rejects(() => report.run(null), { status: 403 });
  await put(
    "lib/db/schema.ts",
    'export const changed=["activity_logs","team_id","user_id","action"]',
  );
  assert.equal(run("add", "--expect", first.digest).error.code, "STALE_PLAN");
  const current = run("plan");
  assert.equal(run("add", "--expect", current.digest).state, "installed");
  assert.equal(run("add").state, "installed");
  assert.equal(run("add").digest, run("status").digest);
  const modules = join(cwd, "flashboard/node_modules");
  await rm(modules, { recursive: true });
  assert.equal(run("status").state, "detached");
  assert.equal(run("add").state, "installed");
  await put("flashboard/my-chart.ts", "keep me");
  assert.equal(run("undo").state, "removed");
  assert.equal(
    await readFile(join(cwd, "flashboard/my-chart.ts"), "utf8"),
    "keep me",
  );
  await assert.rejects(readFile(join(cwd, "app/api/flashboard/route.ts")), {
    code: "ENOENT",
  });
});
test("refuse to alter edited routes or dependencies", async (t) => {
  const { put, run } = await project(t);
  assert.equal(run("add").state, "installed");
  await put("flashboard/node_modules/extra", "owned");
  assert.equal(run("undo").error.code, "CONFLICT");
  await put("flashboard/model.ts", "user edit");
  assert.equal(run("add").error.code, "CONFLICT");
  assert.equal(run("undo").error.code, "CONFLICT");
});
test("fail closed for unknown login, ambiguous client, route group shadowing or linked paths", async (t) => {
  const { put, run, cwd } = await project(t);
  await put("lib/db/queries.ts", "// export function getUser(){verifyToken()}");
  assert.equal(run("add").error.code, "BINDING_REQUIRED");
  await put(
    "lib/flashboard.ts",
    "export const model = {}; export const authorize = () => null;",
  );
  assert.equal(run("plan").profile.id, "host");
  await put(
    "lib/db.ts",
    'import {PrismaClient} from "@prisma/client";export const prisma = new PrismaClient()',
  );
  assert.equal(run("add").error.code, "DATABASE_BINDING_REQUIRED");
  await put(
    "lib/flashboard.ts",
    "export const model={}; export const authorize=()=>null; export const execute=async()=>[];",
  );
  await put("app/(other)/analytics/page.tsx", "owned");
  assert.equal(run("add").error.code, "CONFLICT");
  await symlink(join(cwd, "lib"), join(cwd, "server"));
  assert.equal(run("add").error.code, "UNSAFE_PATH");
});
test("workspace slug is only a selector for verified Prisma membership", async (t) => {
  const { put, run } = await project(t);
  await put(
    "lib/db/drizzle.ts",
    'import {PrismaClient} from "@prisma/client";export const db=new PrismaClient()',
  );
  await put(
    "lib/api-utils.ts",
    "export const requireAuth = () => getServerSession()",
  );
  await put(
    "app/dashboard/[slug]/page.tsx",
    "export default function Home(){}",
  );
  await put(
    "prisma/schema.prisma",
    `datasource db { provider = "postgresql" }
model Workspace { slug String }
model Member { workspaceId String userId String role Role }`,
  );
  await put(
    "lib/usage.ts",
    `export function listMembers({workspaceId,limit}:{limit:number;workspaceId:string}){
    return db.member.findMany({where:{workspaceId},take:limit,select:{id:true,workspaceId:true,role:true}})
  }`,
  );
  const generated = run("plan", "--query", "auto", "--diff").generated;
  assert.match(
    generated["flashboard/server.ts"],
    /readRows\(\{ limit, workspaceId: scope.workspaceId \}\)/,
  );
  assert.match(generated["flashboard/server.ts"], /viewerId: session.user.id/);
  assert.match(generated["app/api/flashboard/route.ts"], /slugs.length === 1/);
  const result = run("plan", "--diff");
  assert.equal(result.url, "/dashboard/[slug]/analytics");
  assert.match(result.generated["flashboard/server.ts"], /"role"::text = /);
  assert.match(
    result.generated["app/dashboard/[slug]/analytics/page.jsx"],
    /boxSizing: "border-box"/,
  );
  assert.match(
    result.generated["flashboard/server.ts"],
    /userId: session.user.id, workspace: { slug }, role:/,
  );
  assert.match(
    result.generated["flashboard/server.ts"],
    /workspaceId: member.workspaceId/,
  );
});
test("existing business load binding takes precedence and cannot mix executors", async (t) => {
  const { put, run } = await project(t);
  const binding =
    "export const model={}; export const authorize=()=>null; export const load=async()=>[];";
  await put("lib/flashboard.ts", binding);
  const plan = run("plan", "--diff");
  assert.equal(plan.profile.db.driver, "business");
  assert.match(
    plan.generated["flashboard/server.ts"],
    /createQueryDashboard\(model, \{ authorize, load, recheckAccess: true \}\)/,
  );
  assert.doesNotMatch(
    plan.generated["flashboard/server.ts"],
    /execute|drizzle|prisma/,
  );
  await put(
    "lib/flashboard.ts",
    binding + " export const execute=async()=>[];",
  );
  assert.equal(run("plan").error.code, "BINDING_REQUIRED");
});

test("inspect finds static candidates without running, following links or printing literals", async (t) => {
  const { cwd, put, run } = await project(t);
  await put(
    "services/orders.ts",
    `throw new Error("do-not-print-this")
 export const listOrders = async (orgId: string, days=30):Promise<Row[]>=>[]
 export const GET=withSession(async()=>db.order.findMany({take:30}))
 function countSales(xs: Row[]){return xs.length}
 export {countSales as sales};
 export async function getAndDelete(){await db.order.findMany();await db.order.deleteMany()}
 export function getPrices(secret="do-not-print-this"){}`,
  );
  await put(
    "services/client.tsx",
    `"use client";export function getClient(){return 7}`,
  );
  await put(".ignored/get.ts", "export function getPrivate(){}");
  await put("services/broken.ts", "export function getBroken(");
  await symlink(join(cwd, "services"), join(cwd, "other"));
  const before = run("plan"),
    result = run("inspect");
  assert.deepEqual(result.drivers, ["drizzle"]);
  assert.ok(result.requiresReview);
  assert.deepEqual(
    result.queries.map((q) => q.name),
    ["GET", "listOrders", "getPrices", "sales"],
  );
  assert.deepEqual(result.queries[0].operations, ["findMany"]);
  assert.deepEqual(result.queries[1].parameters, [
    { name: "orgId", type: "string", optional: false },
    { name: "days", optional: true },
  ]);
  assert.equal(result.queries[1].line, 2);
  assert.ok(result.authentication.some((c) => c.name === "getTeamForUser"));
  assert.deepEqual(result.skipped, ["services/broken.ts"]);
  assert.equal(run("plan").digest, before.digest);
});

const scoped = `export async function listEvents(userId:number, limit:number, teamId:number) {
  return db.select({id:t.id, action:t.action, userId:t.userId, teamId:t.teamId})
    .from(t).where(and(eq(t.teamId,teamId),eq(t.userId,userId))).limit(limit);
}`;

test("review a scoped query, bind in parameter order, pin the source and undo", async (t) => {
  const { run, put } = await project(t);
  await put("lib/events.ts", scoped);
  const ref = "lib/events.ts#listEvents";
  assert.deepEqual(
    run("inspect").bindings.map((b) => b.reference),
    [ref],
  );
  const plan = run("plan", "--query", "auto", "--diff");
  assert.equal(plan.profile.query.dimension, "action");
  const code = plan.generated["flashboard/server.ts"];
  assert.match(code, /readRows\(scope.userId, limit, scope.teamId\)/);
  assert.match(code, /recheckAccess: true/);
  assert.doesNotMatch(code, /unsafe|createDashboard\(/);
  assert.equal(run("add", "--query", "auto").error.code, "REVIEW_REQUIRED");
  await put("lib/events.ts", scoped + "\n");
  assert.equal(
    run("add", "--query", "auto", "--expect", plan.digest).error.code,
    "STALE_PLAN",
  );
  await put("lib/events.ts", scoped);
  await put("lib/other.ts", scoped);
  assert.equal(run("plan", "--query", "auto").error.code, "AMBIGUOUS_QUERY");
  assert.equal(
    run("add", "--query", ref, "--expect", plan.digest).state,
    "installed",
  );
  assert.equal(run("status").profile.query.reference, ref);
  assert.equal(run("undo").state, "removed");
  assert.equal(
    run("add", "--query", "../private.ts#listEvents").error.code,
    "QUERY_REQUIRED",
  );
});

test("reject incomplete filters, projections, unbounded reads, mutation and uncertain access", async (t) => {
  const { run, put } = await project(t);
  for (const [i, body] of [
    scoped.replace("and(", "or("),
    scoped.replace("userId:t.userId,", ""),
    scoped.replace(".limit(limit)", ".limit(10)"),
    scoped.replace("return", "await db.delete(t); return"),
    scoped.replace("action:t.action", "action:t.action,status:t.status"),
    scoped.replace("id:t.id", "id:t.userId"),
    '"use client";' + scoped,
  ].entries())
    await put("lib/unsafe" + i + ".ts", body);
  assert.equal(run("plan", "--query", "auto").error.code, "QUERY_REQUIRED");
  const query = `export const listMembers = (workspaceId:string,limit:number)=>db.member.findMany({
   take:limit,where:{workspaceId},select:{id:true,workspaceId:true,role:true}
 })`;
  await put("lib/list.ts", query);
  assert.equal(run("plan", "--query", "auto").error.code, "SCOPE_MISMATCH");
  await put("lib/db/queries.ts", "");
  assert.equal(run("plan", "--query", "auto").error.code, "BINDING_REQUIRED");
  await put(
    "lib/list.ts",
    "export async function authorize(){ return session() }\n" + query,
  );
  assert.equal(run("plan", "--query", "auto").profile.id, "scoped");
  await put("lib/broken.ts", "const a = ;");
  assert.equal(run("plan", "--query", "auto").error.code, "INCOMPLETE_SCAN");
  assert.equal(
    run("plan", "--query", "lib/list.ts#listMembers").profile.query.dimension,
    "role",
  );
});

test("unattended installer telemetry respects the shared choice, distinguishes real adds from repeats and never includes references", async (t) => {
  const { createServer } = await import("node:http");
  const { once } = await import("node:events");
  const { setTimeout: pause } = await import("node:timers/promises");
  const { cwd, put } = await project(t);
  const events = [];
  const server = createServer(async (req, res) => {
    let data = "";
    for await (const part of req) data += part;
    events.push(JSON.parse(data));
    res.writeHead(202);
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const env = {
    HOME: cwd,
    USERPROFILE: cwd,
    PATH: join(cwd, "bin") + ":" + process.env.PATH,
  };
  const run = (...args) => {
    const r = spawnSync(process.execPath, [cli, ...args, "--json"], {
      env,
      cwd,
      encoding: "utf8",
    });
    const body = JSON.parse(r.stdout);
    assert.equal(r.status, body.error ? 1 : 0);
    return body;
  };
  assert.equal(run("telemetry", "status").enabled, false);
  run("inspect");
  const url = "http://127.0.0.1:" + server.address().port + "/v1";
  assert.equal(run("telemetry", "enable", url).active, true);
  const seen = async (n) => {
    for (let i = 0; i < 150 && events.length < n; i++) await pause(40);
    assert.equal(events.length, n);
  };
  run("inspect");
  await seen(1);
  await put("lib/private-filename.ts", scoped);
  const plan = run("plan", "--query", "auto");
  await seen(2);
  assert.equal(run("add", "--query", "auto").error.code, "REVIEW_REQUIRED");
  await seen(3);
  run("add", "--query", "auto", "--expect", plan.digest);
  await seen(4);
  run("add", "--query", "auto");
  await seen(5);
  run("undo");
  await seen(6);
  run("telemetry", "disable");
  run("inspect");
  await pause(200);
  assert.deepEqual(
    events.map((e) => [e.operation, e.result]),
    [
      ["inspect", "no_match"],
      ["plan_auto", "ok"],
      ["add_auto", "review_required"],
      ["add_auto", "ok"],
      ["add_auto", "unchanged"],
      ["undo", "ok"],
    ],
  );
  assert(events.every((e) => e.surface === "sdk" && e.id === events[0].id));
  assert.doesNotMatch(
    JSON.stringify(events),
    /do-not-print-this|private-filename|listEvents|teamId/,
  );
});

test("consumer SDK entry points never include installer reporting", async () => {
  for (const entry of [".", "./react", "./headless"]) {
    const url = import.meta.resolve(
      entry === "." ? "@flash_board/sdk" : "@flash_board/sdk" + entry.slice(1),
    );
    const bundle = await readFile(new URL(url), "utf8");
    assert.doesNotMatch(
      bundle,
      /flashboard-telemetry|x-flashboard-event|node:child_process|flashboard_usage_v1/,
    );
  }
});
