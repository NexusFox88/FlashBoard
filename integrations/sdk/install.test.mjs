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
    /createQueryDashboard\(model, \{ authorize, load \}\)/,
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
