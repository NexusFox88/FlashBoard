import { syntheticRelease } from "./support/release-receipt.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  installationEvidence,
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
test("U01 verifies both architectures without depending on receipt order", () => {
  const { tag, receipt } = syntheticRelease(release, sourceCommit);
  for (const group of receipt.publicAcceptance) group.receipts.reverse();
  receipt.publicAcceptance.reverse();
  assert.deepEqual(
    publication(release, tag, receipt),
    registration.publication,
  );
});

test("U01 rejects an unrelated release tag even when every receipt is green", () => {
  const { tag, receipt } = syntheticRelease(release, sourceCommit);
  assert.throws(
    () =>
      publication(release, { ...tag, sourceCommit: "f".repeat(40) }, receipt),
    /U01/,
  );
});

test("U01 refuses drafts, mismatched packages and missing, local or wrong-image acceptance receipts", () => {
  const { tag, receipt } = syntheticRelease(release, sourceCommit);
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

for (const [name, edit] of Object.entries({
  "mismatched package integrity": (_, pg) => {
    pg.packages["@flash_board/cli"] = pg.packages["@flash_board/client"];
  },
  "missing install lock": (_, pg) => {
    delete pg.packages;
  },
  "missing registry integrity": (r) => {
    delete r.publicRegistries.packages[1].integrity;
  },
  "repeated package": (r) =>
    r.publicRegistries.packages.push(r.publicRegistries.packages[0]),
  "duplicate install receipt": (r) =>
    r.publicAcceptance[0].receipts.push(r.publicAcceptance[0].receipts[0]),
  "runner mislabelled as ARM": (_, pg) => {
    pg.publishedImage.architecture = "amd64";
  },
  "wrong platform image": (_, pg) => {
    pg.publishedImage.id = "sha256:" + "d".repeat(64);
  },
  "wrong period": (_, pg) => {
    pg.embeddedRelease.current = 121;
  },
  "failed rollback": (_, pg) => {
    pg.embeddedRelease.rollback = false;
  },
  "missing renewal": (_, pg) => pg.renewals.pop(),
  "missing tutorial": (_, pg, t) => {
    delete t.demos;
  },
  "different login image": (_, pg, t) => {
    t.demos.onboarding.image = pg.image;
  },
  "missing logout": (_, pg, t) => {
    t.demos.onboarding.checks = t.demos.onboarding.checks.filter(
      (x) => x !== "logout",
    );
  },
  "missing phone viewport": (_, pg, t) =>
    t.demos["demo-controls"].results.pop(),
  "extra KPI query": (_, pg, t) => {
    t.demos["demo-controls"].results[1].fixedQueriesPerChange = 1;
  },
  "wrong comparison total": (_, pg, t) => {
    t.demos["demo-controls"].results[0].amounts["US-2"][0] = 201;
  },
  "detail leak": (_, pg, t) => {
    t.demos["demo-controls"].results[0].detailDenied = false;
  },
  "stale session accepted": (_, pg, t) => {
    t.demos["demo-controls"].results[1].oldSessionDenied = false;
  },
}))
  test("U01 rejects " + name + " despite a successful workflow", () => {
    const { tag, receipt } = syntheticRelease(release, sourceCommit);
    edit(
      receipt,
      receipt.publicAcceptance[0].receipts[1],
      receipt.publicAcceptance[2].receipts[0],
    );
    assert.throws(() => publication(release, tag, receipt), /U01/);
  });

test("U01 release preflight is read-only and init rejects a failed install before writing a journal", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fb-onboarding-preflight-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { tag, receipt } = syntheticRelease(release, sourceCommit);
  const cli = join(process.cwd(), "scripts/record-onboarding.mjs");
  const call = (...args) =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: dir + ":" + process.env.PATH },
    });
  // A local stub models the three GitHub reads without contacting a remote or exposing a token.
  await writeFile(
    join(dir, "gh"),
    `#!/usr/bin/env node
const fs=require("node:fs");
const [action,sub,arg]=process.argv.slice(2);
const {tag,receipt}=JSON.parse(fs.readFileSync("fixture.json"));
if(action==="api" && sub==="repos/NexusFox88/FlashBoard/commits/v0.3.0")
  console.log(JSON.stringify({sha:tag.sourceCommit}));
else if(action==="release" && arg==="v0.3.0" && ["view","download"].includes(sub))
  console.log(JSON.stringify(sub==="view"?tag:receipt));
else process.exit(1);
`,
    { mode: 0o700 },
  );
  const save = () =>
    writeFile(join(dir, "fixture.json"), JSON.stringify({ tag, receipt }));
  await save();
  await writeFile(
    join(dir, "roster.json"),
    JSON.stringify({ release, people }),
  );
  const files = await readdir(dir);
  const ok = call("check-release", release);
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), {
    release,
    ...registration.publication,
  });
  assert.deepEqual(await readdir(dir), files);
  assert.equal(call("check-release", "0.2.2").status, 2);
  receipt.publicAcceptance[2].receipts[1].demos.onboarding.checks = [];
  await save();
  for (const args of [
    ["check-release", release],
    ["init", "events.jsonl", "roster.json"],
  ]) {
    const rejected = call(...args);
    assert.equal(rejected.status, 2);
    assert.match(
      rejected.stderr,
      /native\/tutorial-sqlite\/arm64 missing no-config-demo/,
    );
  }
  assert.deepEqual(await readdir(dir), files);
});

test("U01 checks installation evidence before a tag exists but still requires publication to register", () => {
  const { receipt, tag } = syntheticRelease(release, sourceCommit);
  assert.doesNotThrow(() => installationEvidence(release, receipt));
  assert.throws(() => publication(release, undefined, receipt), /U01/);
  assert.throws(
    () => publication(release, { ...tag, isDraft: true }, receipt),
    /U01/,
  );
  receipt.publicAcceptance[2].receipts[1].demos.onboarding.checks = [];
  assert.throws(
    () => installationEvidence(release, receipt),
    /arm64 missing no-config-demo/,
  );
});

test("U01 0.3.1 checks order returns in both PostgreSQL profiles, architectures and widths", () => {
  const version = "0.3.1";
  const { receipt } = syntheticRelease(version, sourceCommit);
  const rows = receipt.publicAcceptance
    .filter((group) => group.source === "postgres")
    .flatMap((group) => group.receipts);
  assert.equal(rows.length, 4);
  const verify = () => installationEvidence(version, receipt);
  assert.throws(verify, /order return/);
  for (const row of rows)
    row.orderReturn = {
      foreignOrderDenied: true,
      privateViewDenied: true,
      results: [390, 1340].map((width) => ({
        width,
        order: 1,
        restoredTotal: 3000,
        deepLinkReload: true,
        unfilteredQueries: 0,
        downgradeQueries: 0,
      })),
    };
  assert.doesNotThrow(verify);
  for (const row of rows) {
    const original = structuredClone(row.orderReturn);
    for (const corrupt of [
      (r) => delete r.privateViewDenied,
      (r) => (r.foreignOrderDenied = false),
      (r) => (r.results[0].width = 1340),
      (r) => (r.results[0].unfilteredQueries = 1),
      (r) => (r.results[1].downgradeQueries = 1),
      (r) => (r.results[1].deepLinkReload = false),
      (r) => (r.results[1].order = 6),
      (r) => (r.results[0].restoredTotal = 5400),
    ]) {
      corrupt(row.orderReturn);
      assert.throws(verify, /order return/);
      row.orderReturn = structuredClone(original);
    }
  }
});
for (const version of ["0.3.2", "0.3.3", "0.4.0", "0.8.0"])
  test("Public checks accumulate through " + version, () => {
    const build =
      version === "0.8.0"
        ? "a677ce1aea3d2cbfa8f40c6d483768236b9c3f1e"
        : sourceCommit;
    const { receipt } = syntheticRelease(version, build);
    const rows = receipt.publicAcceptance
      .filter((g) => g.source === "postgres")
      .flatMap((g) => g.receipts);
    const verify = () => installationEvidence(version, receipt);
    for (const row of rows)
      row.orderReturn = {
        foreignOrderDenied: true,
        privateViewDenied: true,
        results: [390, 1340].map((width) => ({
          width,
          order: 1,
          restoredTotal: 3000,
          deepLinkReload: true,
          unfilteredQueries: 0,
          downgradeQueries: 0,
        })),
      };
    assert.throws(verify, /React build/);
    for (const r of rows)
      r.reactInstall = {
        typecheck: true,
        productionBundle: true,
        results: [1280, 390].map((width) => ({
          width,
          initialQueries: 1,
          total: 5400,
          filtered: 3000,
          theme: true,
        })),
      };
    if (version !== "0.3.2") {
      assert.throws(verify, /analytics scope/);
      for (const r of rows)
        r.analyticsInstall = {
          hiddenDimensionDenied: true,
          results: [1280, 390].map((width) => ({
            width,
            comparison: [120, 100, 20, 0.2],
            markets: [5400, 3000, 2400, 5400],
            rendererSwitchQueries: 0,
          })),
        };
    }
    if (version === "0.4.0" || version === "0.8.0") {
      assert.throws(verify, /project receipt/);
      for (const r of rows)
        r.projectInstall = {
          metadataBackend: r.profile === "base" ? "json" : "sqlite",
          assets: 4,
          secondPullChanges: 0,
          offline: true,
          modified: 1,
          affected: 2,
          deletions: 0,
          developerDenied: true,
          driftDenied: true,
          retry: "unchanged",
          widths: [1280, 390],
          live: 150,
          draft: 240,
          published: 240,
          rollback: 150,
        };
    }
    assert.doesNotThrow(verify);
    if (version === "0.8.0") {
      const base = receipt.publicAcceptance[0];
      const head = "4144d140b20e232d806180df0884bb1ec283a580";
      base.workflow = {
        conclusion: "success",
        headSha: head,
        databaseId: 51971171130,
      };
      assert.doesNotThrow(verify);
      base.workflow.databaseId++;
      assert.throws(verify, /two public installation receipts/);
      base.workflow.databaseId--;
      for (const row of base.receipts) {
        row.publishedImage.sourceCommit = head;
        assert.throws(verify, /image revision/);
        row.publishedImage.sourceCommit = build;
      }
    }
    for (const r of rows) {
      const copy = structuredClone(r);
      r.reactInstall.results[1].initialQueries++;
      assert.throws(verify, /React mount/);
      r.reactInstall = copy.reactInstall;
      if (r.analyticsInstall) {
        r.analyticsInstall.results[0].rendererSwitchQueries++;
        assert.throws(verify, /analytics panel/);
        r.analyticsInstall = copy.analyticsInstall;
      }
      if (r.projectInstall) {
        r.projectInstall.rollback = 240;
        assert.throws(verify, /project receipt/);
        r.projectInstall = copy.projectInstall;
      }
    }
  });
