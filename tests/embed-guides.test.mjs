import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import {
  analyticsQuerySchema,
  embedInputSchema,
  embedSessionRevokeSchema,
} from "@flash_board/schema";

test("standalone embed reference examples compile, use the SDK contract and fail closed", async (t) => {
  await mkdir(".test-runtime", { recursive: true });
  const work = await mkdtemp(".test-runtime/embed-api-");
  t.after(() => rm(work, { recursive: true, force: true }));
  const files = [];
  const config = JSON.parse(await readFile("docs/site/docs.json", "utf8"));
  const pages = (await readdir("docs/embed")).filter((n) => n.endsWith(".md"));
  const required = [
    "allowed-origins",
    "analytics-catalog",
    "create-embed-session",
    "deep-links",
    "export-permissions",
    "iframe-events",
    "query-chart",
    "renew-embed-session",
    "revoke-embed-session",
    "revoke-user-access",
    "row-level-security",
    "viewer-http",
  ];
  for (const slug of required) assert(pages.includes(slug + ".md"), slug);
  for (const page of pages) {
    const name = page.slice(0, -3);
    assert(JSON.stringify(config.navigation).includes('"' + name + '"'));
    const text = await readFile("docs/embed/" + page, "utf8");
    if (name === "viewer-http") {
      const body = text.match(/^```json\n([\s\S]+?)^```/m);
      assert(body, page);
      const query = analyticsQuerySchema.parse(
        JSON.parse(body[1].replace("<catalog viewId>", "orders")),
      );
      assert.equal(query.viewId, "orders");
      assert.deepEqual(query.metrics, ["revenue"]);
      assert.deepEqual(query.dimensions, ["country"]);
      continue;
    }
    const snippet = text.match(/^```ts\n([\s\S]+?)^```/m);
    assert(snippet, page);
    const file = join(work, name + ".mts");
    await writeFile(file, snippet[1]);
    files.push(file);
  }
  execFileSync(process.execPath, [
    "node_modules/typescript/bin/tsc",
    "--strict",
    "--skipLibCheck",
    "--target",
    "es2022",
    "--module",
    "nodenext",
    ...files,
  ]);
  const load = (name) =>
    import(pathToFileURL(resolve(work, name + ".mjs")).href);
  const { issueForMember } = await load("row-level-security");
  const issuer = {
    createEmbed: (_, input) => embedInputSchema.parse(input),
    revokeEmbedSessions: (_, input) => {
      embedSessionRevokeSchema.parse(input);
      return { revoked: 1 };
    },
  };
  assert.throws(() =>
    issueForMember(issuer, "sales", null, "https://app.example.com"),
  );
  const grant = issueForMember(
    issuer,
    "sales",
    "acme",
    "https://app.example.com",
  );
  assert.deepEqual(grant.rowFilters, [
    { field: "tenant", op: "eq", value: "acme" },
  ]);
  assert.deepEqual(grant.permissions, {});
  const { closeLogin } = await load("revoke-embed-session");
  assert.equal(await closeLogin(issuer, "sales", "sample"), 1);
  const { downloadSummary } = await load("export-permissions");
  await assert.rejects(
    downloadSummary({ exportChart: () => ({ truncated: true }) }, "sales"),
    /Narrow/,
  );
});
