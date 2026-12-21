import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  publication,
  replay,
  reviewCohort,
} from "../scripts/record-onboarding.mjs";
import { scoreOnboarding } from "../scripts/score-onboarding.mjs";

// Synthetic only. Every generated file stays in an isolated test directory.
const release = "0.3.0",
  sourceCommit = "a".repeat(40);
const iso = (ms) => new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
const people = Array.from({ length: 5 }, (_, i) => ({
  project: "p" + i,
  participant: "u" + i,
  evidence: "log" + i,
  database: i < 3 ? "postgresql" : "mysql",
  databaseVersion: "1",
  agent: i < 2 ? "claude-code" : "codex",
}));
const registration = {
  release,
  people,
  registeredAt: iso(0),
  publication: { sourceCommit, verifiedAt: iso(-2), publishedAt: iso(-1) },
};
const entry = (project, action, ms) => ({ project, action, at: iso(ms) });
function complete() {
  return [
    registration,
    ...people.flatMap(({ project }, i) =>
      [
        "readme",
        "demo-filter",
        "metric-match",
        "host-filter",
        "switch-denied",
        "logout-denied",
        "finish",
      ].map((action, j) =>
        entry(
          project,
          action,
          2000000 * i +
            [0, 300000, 900000, 1100000, 1500000, 1800000, 1800500][j],
        ),
      ),
    ),
  ];
}
async function files(t) {
  const dir = await mkdtemp(join(tmpdir(), "fb-u01-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const journal = join(dir, "journal.jsonl"),
    out = join(dir, "u01-test.json");
  const run = (command, ...args) =>
    spawnSync(
      process.execPath,
      ["scripts/record-onboarding.mjs", command, journal, ...args],
      { encoding: "utf8" },
    );
  return { dir, journal, out, run };
}
test("U01 starts at README, keeps original order, requires live login checks and never refunds time", () => {
  const log = complete();
  assert.equal(scoreOnboarding(replay(log)).completed, 5);
  const practice = [{ ...registration, publication: null }, ...log.slice(1)];
  assert.equal(scoreOnboarding(replay(practice)).passed, false);
  const started = log.slice(0, 2);
  for (const bad of [
    [registration, entry("p1", "readme", 10)],
    [...started, entry("p0", "readme", 1)],
    [...started, entry("p0", "metric-match", 1)],
    [...started, entry("p0", "pause", 10)],
    [...log.slice(0, 5), entry("p0", "logout-denied", 1500000)],
    [...log.slice(0, 4), entry("p0", "host-filter", 100)],
    [...started, { ...entry("p0", "stop", 5), raw: "do not persist" }],
    [{ ...registration, registeredAt: iso(-10) }],
  ])
    assert.throws(() => replay(bad), /U01/);
  log.splice(2, 0, entry("p0", "block:image", 149000));
  log[3].at = iso(300001);
  const { attempts } = replay(log);
  assert.equal(attempts[0].demo, 300.001);
  assert.equal(scoreOnboarding({ release, attempts }).completed, 4);
  const incident = entry("p4", "unauthorized", 10000000);
  const result = scoreOnboarding(replay([...log, incident]));
  assert.equal(result.critical, 1);
  assert.equal(result.passed, false);
});
test("U01 terminal recorder resumes, retains a dropout, redacts invalid input and disallows practice sign-off", async (t) => {
  const { dir, journal, out, run } = await files(t);
  const file = join(dir, "people.json");
  await writeFile(file, JSON.stringify({ release, people }));
  assert.equal(run("practice", file).status, 0);
  assert.equal(run("practice", file).status, 2);
  assert.equal(run("mark", "p0", "readme").status, 0);
  const privateValue = "invalid-secret@example.com";
  const invalid = run("mark", "p0", privateValue);
  assert.equal(invalid.status, 2);
  assert.doesNotMatch(
    invalid.stderr + (await readFile(journal, "utf8")),
    /invalid-secret/,
  );
  assert.equal(JSON.parse(run("status").stdout).pending[0].next, "demo-filter");
  assert.equal(run("mark", "p0", "stop").status, 0);
  assert.equal(run("export", out).status, 2);
  for (const { project } of people.slice(1)) {
    for (const action of [
      "readme",
      "demo-filter",
      "metric-match",
      "host-filter",
      "switch-denied",
      "logout-denied",
      "finish",
    ]) {
      const r = run("mark", project, action);
      assert.equal(r.status, 0, r.stderr);
    }
  }
  const exported = run("export", out);
  assert.equal(exported.status, 0, exported.stderr);
  assert.deepEqual(JSON.parse(exported.stdout), {
    release,
    practice: true,
    wouldPass: true,
    milestones: { demo: 4, source: 4, embed: 4 },
    completed: 4,
    critical: 0,
    fixFirst: [],
    passed: false,
  });
  assert.equal((await readdir(dir)).filter((f) => f.endsWith(".md")).length, 5);
  await assert.rejects(reviewCohort(out), /practice/);
  assert.equal(run("export", out).status, 2);
});
test("U01 reconciles every reported duration and the exact contents of all five timelines", async (t) => {
  const { dir, journal, out, run } = await files(t);
  await writeFile(
    journal,
    complete()
      .map((row) => JSON.stringify(row))
      .join("\n") + "\n",
  );
  assert.equal(run("export", out).status, 0);
  assert.equal((await reviewCohort(out)).passed, true);
  const original = await readFile(out, "utf8"),
    saved = JSON.parse(original);
  const previous = join(dir, "u01-previous.json");
  await writeFile(previous, original);
  await assert.rejects(reviewCohort(out), /reused/);
  await rm(previous);
  saved.attempts[2].embed = 1750;
  await writeFile(out, JSON.stringify(saved));
  await assert.rejects(reviewCohort(out), /disagrees/);
  await writeFile(out, original);
  await writeFile(join(dir, "log3.md"), "unverified");
  await assert.rejects(reviewCohort(out), /timeline differs/);
});
test("U01 allows a fresh group after a failed batch and rejects overlapping or stale sign-offs", async (t) => {
  const { dir, journal, out, run } = await files(t);
  const previous = join(dir, "u01-previous.json");
  const save = async (rows, target) => {
    await writeFile(
      journal,
      rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
    );
    return run("export", target).status;
  };
  const first = complete();
  first.splice(2, 0, entry("p0", "block:image", 1));
  first.splice(10, 0, entry("p1", "block:image", 2000001));
  assert.equal(await save(first, previous), 1);
  assert.deepEqual((await reviewCohort(previous)).fixFirst, ["image"]);
  const next = structuredClone(complete());
  for (const person of next[0].people)
    for (const key of ["project", "participant", "evidence"])
      person[key] += "new";
  for (const row of next.slice(1)) {
    row.project += "new";
    row.at = new Date(Date.parse(row.at) + 11000000).toISOString();
  }
  assert.equal(await save(next, out), 0);
  await assert.rejects(reviewCohort(out), /overlap/);
  const saved = JSON.parse(await readFile(out, "utf8"));
  saved.journal[0].registeredAt = iso(10500000);
  await writeFile(out, JSON.stringify(saved));
  assert.equal((await reviewCohort(out)).passed, true);
  await assert.rejects(reviewCohort(previous), /latest/);
});
test("U01 refuses drafts, mismatched packages and missing, local or wrong-image acceptance receipts", () => {
  const tag = { tagName: "v" + release, publishedAt: iso(-1), isDraft: false };
  const wf = { headSha: sourceCommit, conclusion: "success" };
  const digest = "sha256:" + "b".repeat(64);
  const receipt = {
    version: release,
    sourceCommit,
    verifiedAt: iso(-2),
    publication: wf,
    publicRegistries: {
      version: release,
      sourceCommit,
      anonymousRegistryChecks: true,
      packages: ["schema", "cli", "client", "react"].map((name) => ({
        name: "@flash_board/" + name,
        version: release,
      })),
      images: [release, release + "-native"].map((tag) => ({ tag, digest })),
    },
    publicAcceptance: [
      ["base", "postgres"],
      ["native", "postgres"],
      ["native", "tutorial-sqlite"],
    ].map(([profile, source]) => ({
      workflow: wf,
      profile,
      source,
      receipts: ["ubuntu-24.04", "ubuntu-24.04-arm"].map((runner) => ({
        runner,
        profile,
        version: release,
        passed: true,
        packageSource: "npm",
        sourceBuildPerformed: false,
        source: source === "postgres" ? "postgresql-fixture" : source,
        publishedImage: {
          sourceCommit,
          digests: ["ghcr.io/nexusfox88/flashboard@" + digest],
        },
        image: "ghcr.io/nexusfox88/flashboard@" + digest,
      })),
    })),
  };
  assert.deepEqual(
    publication(release, tag, receipt),
    registration.publication,
  );
  assert.throws(() => publication(release, { ...tag, isDraft: true }, receipt));
  for (const edit of [
    (o) => o.publicRegistries.packages.pop(),
    (o) => o.publicAcceptance.pop(),
    (o) => (o.publicAcceptance[1].receipts[0].source = "tutorial-sqlite"),
    (o) => (o.publicAcceptance[2].receipts[1].publishedImage.digests = []),
    (o) => o.publicAcceptance[0].receipts.pop(),
    (o) => (o.publicAcceptance[1].receipts[1].image = "different"),
    (o) => (o.publicAcceptance[1].receipts[0].sourceBuildPerformed = true),
  ]) {
    const invalid = structuredClone(receipt);
    edit(invalid);
    assert.throws(() => publication(release, tag, invalid), /U01/);
  }
});
