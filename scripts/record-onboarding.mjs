import { matchesBuild, matchesInstallRun } from "./release-revisions.mjs";
// Observer-side only. No participant installs this tool or sends telemetry.
import { execFileSync } from "node:child_process";
import {
  appendFile,
  lstat,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  scoreOnboarding,
  validateRelease,
  validateRoster,
} from "./score-onboarding.mjs";

class Invalid extends Error {}
function check(ok, message) {
  if (!ok) throw new Invalid("U01 " + message);
}
const keys = (o, fields) =>
  isDeepStrictEqual(Object.keys(o).sort(), fields.split(" ").sort());
const stamp = (s) => typeof s === "string" && Number.isFinite(Date.parse(s));

// The public SQLite job runs both demos with its installed CLI and pinned image.
function checkDemo(r, where) {
  const login = r.demos?.onboarding;
  check(
    login?.passed === true &&
      login.image === r.image &&
      Array.isArray(login.checks),
    where + " missing login checks on this image.",
  );
  for (const name of [
    "no-config-demo",
    "real-sqlite",
    "iframe-filter",
    "oidc-browser-login",
    "signed-identity",
    "two-tenants",
    "same-browser-account-switch",
    "browser-policy-override-ignored",
    "authenticated-host-filter",
    "permission-downgrade-clears-filter-and-orders",
    "summary-direct-query-denied",
    "unauthenticated-denied",
    "unassigned-denied",
    "renewal-preserves-filter",
    "grant-removal",
    "logout",
    "issued-iframe-session-revocation",
    "permission-removal-revokes-existing-session",
  ])
    check(login.checks.includes(name), where + " missing " + name + ".");
  const controls = r.demos?.["demo-controls"];
  check(
    controls?.passed === true &&
      Array.isArray(controls.results) &&
      controls.results.length === 2,
    where + " missing host controls.",
  );
  for (const width of [1340, 390]) {
    const view = controls.results.find((v) => v?.width === width);
    check(
      view?.detailDenied === true && view.oldSessionDenied === true,
      where + " viewer access at " + width + "px.",
    );
    check(
      view.trendQueriesPerChange === 1 && view.fixedQueriesPerChange === 0,
      where + " chart request counts at " + width + "px.",
    );
    check(
      isDeepStrictEqual(view.amounts, {
        "US-1": [120, 100],
        "US-2": [200, 100],
        "EU-2": [50, 100],
        "-1": [170, 200],
      }),
      where + " comparison amounts at " + width + "px.",
    );
  }
}

function checkOrderReturn(report, where) {
  check(
    report?.foreignOrderDenied === true &&
      report.privateViewDenied === true &&
      Array.isArray(report.results) &&
      report.results.length === 2,
    where + " missing private order return checks.",
  );
  for (const width of [390, 1340]) {
    const result = report.results.find((r) => r?.width === width);
    check(
      result?.order === 1 &&
        result.restoredTotal === 3000 &&
        result.deepLinkReload === true &&
        result.unfilteredQueries === 0 &&
        result.downgradeQueries === 0,
      where + " invalid order return at " + width + "px.",
    );
  }
}

function checkStageInstalls(r, where) {
  const [major, minor, patch] = r.version.split(".").map(Number);
  const atLeast = (m, p) =>
    major > 0 || minor > m || (minor === m && patch >= p);
  if (!atLeast(3, 2)) return;
  const react = r.reactInstall;
  check(
    react?.typecheck === true && react.productionBundle === true,
    where + " missing React build.",
  );
  for (const width of [1280, 390]) {
    const result = unique(
      react.results,
      (row) => row?.width === width,
      "React mount at " + width,
    );
    check(
      result.initialQueries === 1 &&
        result.total === 5400 &&
        result.filtered === 3000 &&
        result.theme === true,
      where + " incorrect React mount at " + width,
    );
    if (!atLeast(3, 3)) continue;
    const custom = r.analyticsInstall;
    check(
      custom?.hiddenDimensionDenied === true,
      where + " missing analytics scope denial.",
    );
    const chart = unique(
      custom.results,
      (row) => row?.width === width,
      "analytics panel at " + width,
    );
    check(
      isDeepStrictEqual(chart.comparison, [120, 100, 20, 0.2]) &&
        isDeepStrictEqual(chart.markets, [5400, 3000, 2400, 5400]) &&
        chart.rendererSwitchQueries === 0,
      where + " incorrect analytics panel at " + width,
    );
  }
  if (!atLeast(4, 0)) return;
  const expected = {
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
  for (const [key, value] of Object.entries(expected))
    check(
      isDeepStrictEqual(r.projectInstall?.[key], value),
      where + " invalid project receipt: " + key,
    );
}

function checkTotals(r, where, tutorial) {
  check(
    r.browserViewports === 2 &&
      r.scopedTotal === (tutorial ? 4000 : 5400) &&
      isDeepStrictEqual(r.renewals, tutorial ? [2600, 2600] : [3000, 3000]),
    where + " scoped totals or renewal results.",
  );
  if (tutorial) return checkDemo(r, where);
  // The first public cohort (0.3.0) predates actions and bookmarks.
  if (r.version !== "0.3.0") checkOrderReturn(r.orderReturn, where);
  checkStageInstalls(r, where);
  const review = r.embeddedRelease;
  check(
    r.sqlModel === true &&
      review?.current === 120 &&
      review.previous === 100 &&
      review.restoredTotal === 350,
    where + " SQL preview or rollback amounts.",
  );
  for (const key of [
    "draftPreview",
    "previousCsv",
    "published",
    "stalePreviewRejected",
    "rollback",
  ])
    check(review[key] === true, where + " missing " + key + ".");
}

function unique(items, predicate, name) {
  const matches = Array.isArray(items) ? items.filter(predicate) : [];
  check(matches.length === 1, "requires one " + name + ".");
  return matches[0];
}

export function publication(release, tag, receipt) {
  const { sourceCommit, verifiedAt } = installationEvidence(release, receipt);
  check(
    tag?.isDraft === false &&
      tag.tagName === "v" + release &&
      stamp(tag.publishedAt) &&
      matchesBuild(release, tag.sourceCommit, sourceCommit),
    "requires a published release matching the verified commit.",
  );
  return { sourceCommit, verifiedAt, publishedAt: tag.publishedAt };
}

export function installationEvidence(release, receipt) {
  validateRelease(release);
  const {
    sourceCommit,
    publicRegistries: registry,
    verifiedAt,
  } = receipt ?? {};
  check(
    receipt?.version === release &&
      stamp(verifiedAt) &&
      /^[a-f0-9]{40}$/.test(sourceCommit) &&
      receipt.publication?.headSha === sourceCommit &&
      receipt.publication?.conclusion === "success" &&
      registry?.sourceCommit === sourceCommit &&
      registry.version === release &&
      registry.anonymousRegistryChecks === true,
    "requires matching registry evidence.",
  );
  const packages = {};
  for (const pkg of ["schema", "client", "react", "cli"]) {
    const name = "@flash_board/" + pkg;
    const entry = unique(registry.packages, (p) => p?.name === name, name);
    check(
      entry.version === release &&
        /^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity),
      "missing version or npm integrity for " + name + ".",
    );
    packages[name] = entry.integrity;
  }
  const digest = /^sha256:[a-f0-9]{64}$/;
  for (const [profile, source] of [
    ["base", "postgres"],
    ["native", "postgres"],
    ["native", "tutorial-sqlite"],
  ]) {
    const scenario = profile + "/" + source;
    const run = unique(
      receipt.publicAcceptance,
      (r) => r?.profile === profile && r.source === source,
      scenario + " workflow",
    );
    const imageTag = release + (profile === "base" ? "" : "-" + profile);
    const image = unique(
      registry.images,
      (i) => i?.tag === imageTag,
      imageTag + " image",
    );
    check(
      run.workflow?.conclusion === "success" &&
        (run.workflow.headSha === sourceCommit || release === "0.8.0") &&
        matchesInstallRun(
          sourceCommit,
          run.workflow.headSha,
          run.workflow.databaseId,
          profile,
        ) &&
        digest.test(image.digest) &&
        Array.isArray(run.receipts) &&
        run.receipts.length === 2,
      scenario + " requires two public installation receipts.",
    );
    for (const [runner, architecture] of [
      ["ubuntu-24.04", "amd64"],
      ["ubuntu-24.04-arm", "arm64"],
    ]) {
      const where = scenario + "/" + architecture;
      const r = unique(
        run.receipts,
        (r) => r?.runner === runner,
        where + " receipt",
      );
      const platform = unique(
        image.platforms,
        (p) => p?.architecture === architecture,
        where + " platform",
      );
      const installed = r.publishedImage;
      check(
        r.passed === true &&
          r.version === release &&
          r.profile === profile &&
          r.source ===
            (source === "postgres" ? "postgresql-fixture" : source) &&
          r.packageSource === "npm" &&
          r.sourceBuildPerformed === false,
        where + " expected public installation without a source build.",
      );
      check(
        isDeepStrictEqual(r.packages, packages),
        where +
          " installed npm packages differ from registry integrity values.",
      );
      check(
        installed?.sourceCommit === sourceCommit &&
          installed.architecture === architecture &&
          digest.test(platform.configDigest) &&
          installed.id === platform.configDigest &&
          Array.isArray(installed.digests) &&
          installed.digests.includes(r.image) &&
          r.image === "ghcr.io/nexusfox88/flashboard@" + image.digest,
        where + " image revision, architecture or digest mismatch.",
      );
      checkTotals(r, where, source === "tutorial-sqlite");
    }
  }
  return { sourceCommit, verifiedAt };
}

export function publicRelease(release) {
  validateRelease(release);
  const repo = "NexusFox88/FlashBoard";
  const gh = (label, ...args) => {
    try {
      return JSON.parse(
        execFileSync("gh", args, {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 30000,
        }),
      );
    } catch {
      throw new Invalid(
        "U01 could not read " +
          label +
          " for v" +
          release +
          ". Check publication and gh access.",
      );
    }
  };
  const version = "v" + release;
  const tag = gh(
    "public release",
    "release",
    "view",
    version,
    "--repo",
    repo,
    "--json",
    "tagName,publishedAt,isDraft",
  );
  check(tag?.isDraft === false, "requires a public release.");
  const commit = gh(
    "tag commit",
    "api",
    "repos/" + repo + "/commits/" + version,
    "--jq",
    "{sha: .sha}",
  );
  const receipt = gh(
    "release-evidence.json",
    "release",
    "download",
    version,
    "--repo",
    repo,
    "--pattern",
    "release-evidence.json",
    "--output",
    "-",
  );
  return publication(release, { ...tag, sourceCommit: commit?.sha }, receipt);
}

const checkpoints = {
  readme: "Opened the README for the first time",
  "demo-filter": "Verified a changed value after filtering the public demo",
  "metric-match": "Matched a filtered metric to the project's sealed reference",
  "host-filter": "Verified the real iframe and host filter after signing in",
  "switch-denied":
    "Switched accounts and verified denial of the previous scope",
  "logout-denied": "Signed out and verified the old session was refused",
  finish: "Closed the observation",
};
const steps = Object.keys(checkpoints);
const stoppedAt = {
  "demo-filter": "demo",
  "metric-match": "reconcile",
  "host-filter": "iframe",
  "switch-denied": "switch",
  "logout-denied": "logout",
};
const flags = {
  assisted: ["unassisted", false],
  "local-build": ["publicOnly", false],
  repeat: ["firstAttempt", false],
  missing: ["missingEvidence", true],
  unauthorized: ["unauthorized", true],
  mismatch: ["undetectedMismatch", true],
  loss: ["dataLoss", true],
};
const issue =
  /^block:(install|image|demo|credentials|connector|model|reconcile|login|iframe|filter|switch|logout|other)$/;

// Replay the original timestamps. No stopwatch restart or hand-entered durations.
export function replay([registration, ...events]) {
  const { release, people, registeredAt, publication: pub } = registration;
  validateRoster(release, people);
  check(
    keys(registration, "release people registeredAt publication") &&
      people.every((p) =>
        keys(p, "participant project evidence agent database databaseVersion"),
      ) &&
      stamp(registeredAt),
    "use only the anonymous roster fields.",
  );
  if (pub !== null)
    check(
      keys(pub, "sourceCommit verifiedAt publishedAt") &&
        /^[a-f0-9]{40}$/.test(pub.sourceCommit) &&
        [pub.verifiedAt, pub.publishedAt].every(
          (d) => stamp(d) && Date.parse(d) <= Date.parse(registeredAt),
        ),
      "registration must follow public acceptance.",
    );
  const attempts = people.map((p, i) => ({
    ...p,
    release,
    sequence: i + 1,
    demo: null,
    source: null,
    embed: null,
    firstAttempt: true,
    publicOnly: true,
    unassisted: true,
    missingEvidence: false,
    unauthorized: false,
    undetectedMismatch: false,
    dataLoss: false,
    blocker: null,
    blockers: [],
  }));
  const positions = people.map(() => 0);
  const start = [];
  let last = Date.parse(registeredAt);
  for (const row of events) {
    const { project, action, at } = row;
    const i = people.findIndex((p) => p.project === project);
    const a = attempts[i];
    check(
      keys(row, "project action at") &&
        a &&
        typeof action === "string" &&
        stamp(at) &&
        Date.parse(at) >= last,
      "unknown project, unexpected field or non-monotonic time.",
    );
    last = Date.parse(at);
    const next = steps[positions[i]];
    // Discovery of an incident after the timer stops must still block sign-off.
    check(next || Object.hasOwn(flags, action), "attempt already closed.");
    if (next === "readme") {
      check(
        action === next && start.length === i,
        "start from README in registered order.",
      );
      start.push(last);
    }
    if (action === "stop") {
      check(next !== "finish", "record finish after the logout check.");
      if (!a.blockers.length) a.blockers.push(stoppedAt[next]);
      positions[i] = steps.length;
    } else if (issue.test(action)) {
      const step = action.slice(6);
      if (!a.blockers.includes(step)) a.blockers.push(step);
    } else if (Object.hasOwn(flags, action)) {
      const [field, value] = flags[action];
      a[field] = value;
    } else {
      check(
        action === next,
        "expected " + next + " or a defined blocker/incident.",
      );
      positions[i]++;
      const seconds = (last - start[i]) / 1000;
      if (action === "demo-filter") a.demo = seconds;
      if (action === "metric-match") a.source = seconds;
      if (action === "logout-denied") a.embed = seconds;
    }
    a.blocker = a.blockers[0] ?? null;
  }
  const pending = attempts.flatMap((a, i) =>
    positions[i] < steps.length
      ? [
          {
            project: a.project,
            next: steps[positions[i]],
            ...(start[i] === undefined
              ? {}
              : { startedAt: new Date(start[i]).toISOString() }),
          },
        ]
      : [],
  );
  return { release, attempts, pending, journal: [registration, ...events] };
}

function materialize(journal) {
  const { release, attempts, pending } = replay(journal);
  check(
    !pending.length,
    "finish or explicitly stop all five attempts before exporting.",
  );
  const report = { release, attempts, journal };
  const timelines = attempts.map((a) => {
    const records = journal.slice(1).filter((e) => e.project === a.project);
    const lines = records.map(({ at, action }) =>
      [
        (Date.parse(at) - Date.parse(records[0].at)) / 1000,
        checkpoints[action] ?? action,
      ].join(" s | "),
    );
    return [
      a.evidence + ".md",
      [
        "# " + a.project + " · " + release,
        "",
        journal[0].publication
          ? "External observation · " + a.evidence
          : "Practice only",
        "",
        a.participant +
          " · " +
          a.agent +
          " · " +
          a.database +
          " " +
          a.databaseVersion,
        "",
        "| Elapsed | Observation |",
        "| ---: | --- |",
        ...lines.map((line) => "| " + line + " |"),
        "",
      ].join("\n"),
    ];
  });
  return { report, timelines, score: scoreOnboarding(report) };
}

async function loadCohort(file) {
  const saved = JSON.parse(await readFile(file, "utf8"));
  const { report, timelines, score } = materialize(saved.journal);
  const pub = report.journal[0].publication;
  check(pub !== null, "practice records cannot be signed off.");
  check(
    isDeepStrictEqual(saved, report),
    "report disagrees with the observed events.",
  );
  for (const [name, content] of timelines)
    check(
      (await readFile(join(dirname(file), name), "utf8")) === content,
      "timeline differs from the recorded events.",
    );
  return { report, score };
}

export async function reviewCohort(file, remote = false) {
  const dir = dirname(file);
  const { report, score } = await loadCohort(file);
  const history = [report];
  for (const name of await readdir(dir)) {
    if (name !== basename(file) && /^u01-[a-z0-9-]+[.]json$/.test(name))
      history.push((await loadCohort(join(dir, name))).report);
  }
  const all = history.flatMap((r) => r.attempts);
  for (const key of ["participant", "project", "evidence"])
    check(
      new Set(all.map((a) => a[key].toLowerCase())).size === all.length,
      "reused " + key + " across cohorts.",
    );
  const start = (r) => Date.parse(r.journal[0].registeredAt);
  history.sort((a, b) => start(a) - start(b));
  for (const [i, previous] of history.slice(0, -1).entries())
    check(
      Date.parse(previous.journal.at(-1).at) <= start(history[i + 1]),
      "cohort registrations overlap.",
    );
  check(history.at(-1) === report, "link the latest completed cohort.");
  if (remote)
    check(
      isDeepStrictEqual(
        report.journal[0].publication,
        publicRelease(report.release),
      ),
      "release records changed.",
    );
  return score;
}

async function main([command, file, arg, action, ...extra]) {
  check(
    !extra.length,
    "unexpected arguments. Do not include any credentials or notes.",
  );
  if (command === "check-release") {
    check(
      arg === undefined && action === undefined,
      "check-release accepts only a version.",
    );
    return { release: file, ...publicRelease(file) };
  }
  const options = { mode: 0o600, flag: "wx" };
  const time = () => new Date().toISOString();
  if (command === "init" || command === "practice") {
    const { release, people } = JSON.parse(await readFile(arg, "utf8"));
    validateRoster(release, people);
    const pub = command === "practice" ? null : publicRelease(release);
    const registration = {
      release,
      people,
      publication: pub,
      registeredAt: time(),
    };
    const state = replay([registration]);
    await writeFile(file, JSON.stringify(registration) + "\n", options);
    return { practice: !pub, pending: state.pending };
  }
  const journal = (await readFile(file, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const practice = journal[0].publication === null;
  if (command === "mark" || command === "status") {
    const entry = { project: arg, action, at: time() };
    if (command === "mark") journal.push(entry);
    const { pending, attempts } = replay(journal);
    if (command === "mark")
      await appendFile(file, JSON.stringify(entry) + "\n");
    return {
      practice,
      pending: pending.map((p) =>
        p.startedAt
          ? {
              ...p,
              elapsedSeconds: (Date.now() - Date.parse(p.startedAt)) / 1000,
            }
          : p,
      ),
      critical: attempts.filter(
        (a) => a.unauthorized || a.undetectedMismatch || a.dataLoss,
      ).length,
    };
  }
  check(command === "export", "use init, practice, mark, status or export.");
  const { report, timelines, score } = materialize(journal);
  check(arg?.endsWith(".json"), "supply a new .json report path.");
  const files = [
    ...timelines.map(([name, data]) => [join(dirname(arg), name), data]),
    [arg, JSON.stringify(report, null, 2) + "\n"],
  ];
  for (const [path] of files) {
    try {
      await lstat(path);
    } catch (e) {
      if (e.code === "ENOENT") continue;
      throw e;
    }
    throw new Invalid(
      "U01 an evidence file already exists. Use a new directory.",
    );
  }
  for (const [path, data] of files) await writeFile(path, data, options);
  if (!score.passed && !score.wouldPass) process.exitCode = 1;
  return score;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2))
    .then((data) => console.log(JSON.stringify(data)))
    .catch((e) => {
      console.error(
        e instanceof Invalid || e.message?.startsWith("Invalid U01 report at ")
          ? e.message
          : "U01 could not read inputs or create new output files. Check paths, format and existing records.",
      );
      process.exitCode = 2;
    });
}
