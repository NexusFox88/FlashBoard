import { lstat, readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { Decimal } from "decimal.js";
import { z } from "zod";
import { ApiError, createClient } from "@flash_board/client";
import { chartQueryInputSchema, type QueryResult } from "@flash_board/schema";
import { readProject, manifest, envFile } from "./project.js";

const number = z.string().regex(/^-?\d{1,60}(?:\.\d{1,60})?$/);
const name = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,100}$/);
const key = z.string().trim().min(1).max(128);
const bound = z
  .object({
    snapshot: key,
    tenant: key,
    identity: key,
    currency: key,
    timezone: key,
    window: key,
    grain: key,
  })
  .strict();
const privateContext = z
  .object({
    environment: name,
    expected: z.record(name, bound),
    sessions: z.record(
      name,
      z
        .object({
          origin: z.string().url(),
          token: z.string().min(1).optional(),
          sessionFile: z.string().refine(isAbsolute).optional(),
          context: bound,
        })
        .strict()
        .refine((v) => !!v.token !== !!v.sessionFile),
    ),
  })
  .strict();
type Session = z.infer<typeof privateContext>["sessions"][string] & {
  token: string;
};
async function privateJson(path: string) {
  const info = await lstat(path);
  if (
    !info.isFile() ||
    info.size > 2 ** 20 ||
    (info.mode & 0o077) !== 0 ||
    (process.getuid && info.uid !== process.getuid())
  )
    throw new Error();
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}
const base = z
  .object({
    id: name,
    asset: z.string().regex(/^dashboard\.[a-z0-9_-]{1,80}$/),
    chart: name,
    session: name,
    context: name,
    query: chartQueryInputSchema.optional(),
  })
  .strict();
const numeric = base.extend({
  field: name,
  expected: number,
  tolerance: number.refine((v) => new Decimal(v).gte(0)).optional(),
});
const marker = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const tenantScope = z.object({ dimension: marker, member: marker });
const period = z.object({ start: key, end: key }).strict();
const example = z.discriminatedUnion("kind", [
  numeric.extend({ kind: z.enum(["amount", "distinct", "restored"]) }),
  numeric.extend({
    kind: z.literal("comparison"),
    current: period,
    previous: period,
  }),
  base.extend({
    kind: z.literal("ratio"),
    field: name,
    numerator: name,
    denominator: name,
    tolerance: number.refine((v) => new Decimal(v).gte(0)).optional(),
  }),
  base.extend({ kind: z.literal("null"), field: name }),
  base.extend({
    kind: z.literal("columns"),
    columns: z.array(name).min(1).max(200),
  }),
  numeric.extend({
    kind: z.literal("isolation"),
    otherSession: name,
    otherContext: name,
    otherExpected: number,
    sharedId: name,
  }),
  base.omit({ query: true }).extend({
    kind: z.literal("iframe"),
    visible: z.string().min(1).max(128),
  }),
]);
const suite = z
  .object({ version: z.literal(1), cases: z.array(example).min(1).max(100) })
  .strict()
  .superRefine(({ cases }, ctx) => {
    const ids = new Set<string>();
    cases.forEach(({ id }, i) => {
      if (ids.has(id))
        ctx.addIssue({
          code: "custom",
          path: ["cases", i, "id"],
          message: "Duplicate case",
        });
      ids.add(id);
    });
  });
type Case = z.infer<typeof example>;
const Exact = Decimal.clone({ precision: 512 });
function exact(value: unknown) {
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= Number.MAX_SAFE_INTEGER
  )
    return new Exact(value);
  if (typeof value === "string" && number.safeParse(value).success)
    return new Exact(value);
}
type Failure = {
  id: string;
  asset: string;
  path: string;
  reason: string;
  expected: string;
  actual: string;
  hint: string;
  requestId?: string;
  exitCode: 1 | 2;
};
function mismatch(
  reason: string,
  path: string,
  expected: string,
  actual: string,
  hint: string,
  exitCode: 1 | 2 = 1,
) {
  return { reason, path, expected, actual, hint, exitCode };
}
const direction = (n: Decimal) =>
  n.isNegative() ? "below reference" : "above reference";

// No result rows, raw filter values, arbitrary exceptions, tokens or URLs enter the report.
export function checkResult(c: Case, r: QueryResult, timezone: string) {
  if (c.kind === "iframe") throw new Error("Use browser check");
  if (c.kind === "columns") {
    if (
      r.columns.length !== c.columns.length ||
      r.columns.some((v, i) => v !== c.columns[i])
    )
      return mismatch(
        "COLUMNS",
        "columns",
        c.columns.length + " authorized columns",
        r.columns.length + " columns or different order",
        "Compare the detail allowlist, aliases and column order.",
      );
    return;
  }
  if (r.truncated || r.rows.length !== 1 || r.rowCount !== 1)
    return mismatch(
      "CARDINALITY",
      "rows",
      "one complete row",
      "unexpected count or truncated",
      "Check grain, join keys, filters and pagination.",
    );
  const row = r.rows[0]!,
    path = "rows.0." + c.field;
  const value = row[c.field];
  if (c.kind === "null") {
    if (value !== null)
      return mismatch(
        "EXPECTED_NULL",
        path,
        "NULL",
        value === undefined ? "missing" : "non-null",
        "Check empty buckets, NULL handling and zero denominators.",
      );
    return;
  }
  if (c.kind === "comparison") {
    const comparison = r.comparison;
    for (const part of ["current", "previous"] as const) {
      if (
        !comparison ||
        comparison[part].start !== c[part].start ||
        comparison[part].end !== c[part].end ||
        comparison[part].timezone !== timezone
      )
        return mismatch(
          "PERIOD",
          "comparison." + part,
          "approved half-open window",
          "different dates or timezone",
          "Check the reporting timezone and comparison boundaries.",
        );
    }
  }
  const actual = exact(value);
  if (!actual)
    return mismatch(
      "NUMERIC_VALUE",
      path,
      "exact decimal",
      "missing or unsafe",
      "Return the aggregate as a precise decimal string.",
    );
  const tolerance = new Exact(c.tolerance ?? 0);
  if (c.kind === "ratio") {
    const n = exact(row[c.numerator]),
      d = exact(row[c.denominator]);
    if (!n || !d || d.isZero())
      return mismatch(
        "RATIO_INPUT",
        path,
        "nonzero denominator",
        "missing or zero",
        "Select both aggregate inputs. Test zero denominators with a null assertion.",
      );
    const diff = actual.times(d).minus(n);
    if (diff.abs().gt(tolerance.times(d.abs())))
      return mismatch(
        "RATIO",
        path,
        "ratio of aggregate inputs",
        direction(diff.times(d)),
        "Divide aggregate totals instead of averaging row ratios.",
      );
    return;
  }
  const delta = actual.minus(c.expected);
  if (delta.abs().gt(tolerance))
    return mismatch(
      c.kind.toUpperCase(),
      path,
      "approved decimal",
      direction(delta),
      "Check the metric formula, distinct keys and tenant filters.",
    );
}
type Target = { environment: string; draftId: string; version: number };
function viewer(baseUrl: string, s: Session) {
  if (new URL(s.origin).origin !== s.origin) throw new Error();
  return createClient({
    baseUrl,
    token: s.token,
    timeoutMs: 15000,
    fetch: (url, options) =>
      fetch(url, {
        ...options,
        redirect: "error",
        headers: {
          ...Object.fromEntries(new Headers(options?.headers)),
          Origin: s.origin,
        },
      }),
  });
}
async function frameCheck(
  baseUrl: string,
  s: Session,
  id: string,
  chartId: string,
  visible: string,
) {
  const unavailable = mismatch(
    "BROWSER_UNAVAILABLE",
    "iframe",
    "Chromium",
    "unavailable",
    "Install the matching playwright-core and Chromium for this job.",
    2,
  );
  const browser = await import("playwright-core")
    .then((p) =>
      p.chromium.launch({
        headless: true,
        env: {
          HOME: process.env.HOME,
          PATH: process.env.PATH,
          TMPDIR: process.env.TMPDIR,
        },
      }),
    )
    .catch(() => undefined);
  if (!browser) return unavailable;
  let requestId: string | undefined;
  let successful: boolean | undefined;
  let visibleValue = false;
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    const host = s.origin + "/__flashboard_acceptance__";
    const url =
      baseUrl.replace(/\/$/, "") +
      "/embed/" +
      encodeURIComponent(id) +
      "#token=" +
      encodeURIComponent(s.token);
    const allowed = new URL(baseUrl).origin;
    const endpoint =
      baseUrl.replace(/\/+$/, "") +
      "/api/dashboards/" +
      encodeURIComponent(id) +
      "/charts/" +
      encodeURIComponent(chartId) +
      "/query";
    // Use only the target tile's network response. A separate CLI query
    // consumes quota and gives the operator an unrelated request ID.
    page.on("response", (response) => {
      if (
        response.url() !== endpoint ||
        response.request().method() !== "POST" ||
        response.frame().parentFrame() !== page.mainFrame()
      )
        return;
      requestId = z.uuid().safeParse(response.headers()["x-request-id"]).data;
      successful = response.ok();
    });
    await page.route("**/*", (route) => {
      const req = route.request();
      if (req.url() === host && req.frame() === page.mainFrame())
        return route.fulfill({
          contentType: "text/html",
          body: "<iframe style='width:100%;height:700px'></iframe>",
        });
      if (new URL(req.url()).origin !== allowed || req.redirectedFrom())
        return route.abort();
      return route.continue();
    });
    await page.goto(host, { timeout: 8000 });
    await page.locator("iframe").evaluate((node, url) => {
      (node as HTMLIFrameElement).src = url;
    }, url);
    const frame = page.frameLocator("iframe");
    await frame
      .getByText(/Draft preview .*Unpublished/)
      .first()
      .waitFor({ timeout: 8000 });
    const tile = frame.locator(`article[data-chart-id="${chartId}"]`);
    await tile
      .locator(".fb-metric, .fb-comparison dd, tbody td")
      .and(frame.getByText(visible, { exact: true }))
      .first()
      .waitFor({ timeout: 8000 });
    visibleValue = true;
    // The text alone could come from a cached HTML shell. Require the
    // renderer to associate that tile with this browser's live request.
    if (
      !successful ||
      !requestId ||
      (await tile
        .locator('details[aria-label="Query diagnostics"] code')
        .textContent({ timeout: 2000 })) !== requestId
    ) {
      throw new Error("Unconfirmed chart response");
    }
  } catch {
    const failure = (actual: string, hint: string, exit: 1 | 2 = 1) => ({
      ...mismatch(
        "IFRAME",
        "iframe",
        "visible draft tile with a matching query",
        actual,
        hint,
        exit,
      ),
      requestId,
    });
    if (successful === undefined)
      return failure(
        "no chart response",
        "Check the preview renderer, parent origin and chart ID.",
      );
    if (!successful)
      return failure(
        "chart query failed",
        "Inspect the chart request and verify the preview grant.",
        2,
      );
    if (!visibleValue)
      return failure(
        "expected value not visible",
        "Compare the chart result, formatter and default filters.",
      );
    return failure(
      "request ID mismatch",
      "Check the X-Request-Id response header and the tile's Query details.",
    );
  } finally {
    await browser.close();
  }
}

function report(passed: number, failures: Failure[]) {
  // An inconclusive check takes precedence over any assertion failures.
  const first = failures.find((f) => f.exitCode === 2) ?? failures[0];
  if (!first) return { exitCode: 0, passed, failures };
  const summary = `${passed} passed, ${failures.length} failed or unavailable. ${first.id} (${first.asset}) at ${first.path} — ${first.hint}`;
  return { exitCode: first.exitCode, passed, failures, summary };
}

function configuration(
  path: string,
  hint: string,
  id = "suite",
  asset = "project",
) {
  return report(0, [
    {
      id,
      asset,
      ...mismatch(
        "TEST_CONFIGURATION",
        path,
        "valid test configuration",
        "missing or invalid",
        hint,
        2,
      ),
    },
  ]);
}

// Only public case identifiers and schema-owned keys may appear in paths.
// Arbitrary Zod messages and private context keys can contain sensitive input.
function invalidCase(input: unknown, path: PropertyKey[]) {
  const [root, index, field] = path;
  if (root !== "cases" || typeof index !== "number")
    return configuration(
      "acceptance.json",
      "Use version 1 and 1–100 valid cases.",
    );
  const raw = z.object({ cases: z.array(z.unknown()) }).safeParse(input).data
    ?.cases[index];
  const labels = z
    .object({
      id: name.catch("suite"),
      asset: base.shape.asset.catch("project"),
    })
    .safeParse(raw).data;
  const key =
    typeof field === "string" &&
    example.options.some((o) => Object.hasOwn(o.shape, field))
      ? field
      : "";
  const hint = ["expected", "otherExpected", "tolerance"].includes(key)
    ? "Use a decimal string and a nonnegative tolerance. Preserve the reviewed value."
    : key === "id"
      ? "Give each case a unique identifier."
      : "Check this case against the schema for its kind.";
  return configuration(
    "acceptance.json.cases." + index + (key ? "." + key : ""),
    hint,
    labels?.id,
    labels?.asset,
  );
}

export async function runAcceptance(
  root = "analytics",
  target?: Target,
  reviewedFiles?: Map<string, string>,
) {
  const failures: Failure[] = [];
  let passed = 0;
  let setup = "project";
  try {
    const files = reviewedFiles ?? (await readProject(root));
    setup = "acceptance.json";
    const input: unknown = JSON.parse(files.get("acceptance.json") ?? "");
    const parsed = suite.safeParse(input);
    if (!parsed.success)
      return invalidCase(input, parsed.error.issues[0]!.path);
    const tests = parsed.data;
    setup = "FLASHBOARD_TEST_CONTEXT";
    const config = privateContext.parse(
      await privateJson(process.env.FLASHBOARD_TEST_CONTEXT!),
    );
    if (target && target.environment !== config.environment)
      return configuration(
        "environment",
        "Use the same test environment as the approved review.",
      );
    setup = "map";
    const map = manifest(files, envFile(config.environment));
    const baseUrl =
      process.env.FLASHBOARD_URL ??
      process.env.BASE_URL ??
      "http://localhost:4170";

    let draftChecks = 0;
    for (const c of tests.cases) {
      let requestId: string | undefined;
      let path = "asset";
      let hint = "Map the dashboard in the selected environment.";
      let reason = "TEST_UNAVAILABLE";
      const contextMismatch = (field: string, fix: string): never => {
        path = field;
        hint = fix;
        reason = "CONTEXT_MISMATCH";
        throw new Error();
      };
      try {
        const id = map.assets[c.asset]?.id;
        if (!id) throw new Error();
        const read = async (
          session: string,
          context: string,
          side = "session",
        ) => {
          const entry = config.sessions[session],
            ref = config.expected[context];
          if (!Object.hasOwn(config.sessions, session) || !entry)
            return contextMismatch(
              side,
              "Register the named viewer session in the private test context.",
            );
          if (!Object.hasOwn(config.expected, context) || !ref)
            return contextMismatch(
              side === "session" ? "context" : "otherContext",
              "Register the independent reference in the private test context.",
            );
          for (const field of bound.keyof().options)
            if (ref[field] !== entry.context[field])
              return contextMismatch(
                side + ".context." + field,
                "Verify this viewer grant against the independent reference before retrying.",
              );
          if (
            ["unknown", "live", "dynamic", "latest"].includes(
              ref.snapshot.toLowerCase(),
            )
          )
            return contextMismatch(
              side + ".context.snapshot",
              "Use a shared frozen snapshot for the reference and viewer data.",
            );
          path = side + ".sessionFile";
          hint =
            "Renew the preview grant and check its absolute path, owner, mode 0600 and token field.";
          const token =
            entry.token ??
            z
              .object({ token: z.string().min(1) })
              .parse(await privateJson(entry.sessionFile!)).token;
          const s = { ...entry, token };
          path = side + ".origin";
          hint =
            "Use the allowed parent origin without a path or trailing slash.";
          const client = viewer(baseUrl, s);
          path = side + ".dashboard";
          hint =
            "Check the service URL, viewer grant, parent origin and access to this dashboard.";
          const board = await client.getDashboard(id);
          if (!board.viewerScope || board.id !== id) throw new Error();
          const draft = board.preview;
          if (
            c.kind === "restored"
              ? !!draft
              : !draft ||
                (target &&
                  (draft.draftId !== target.draftId ||
                    draft.draftVersion !== target.version))
          )
            return contextMismatch(
              side + ".draft",
              c.kind === "restored"
                ? "Use a published session after rollback."
                : "Renew the preview session for the approved draft ID and version.",
            );
          path = "chart";
          hint =
            "Check the chart ID on the selected dashboard and the viewer grant.";
          const chart = board.charts.find((chart) => chart.id === c.chart);
          if (!chart) throw new Error();
          if (draft) draftChecks++;
          const { filters, ...options } =
            (c.kind === "iframe" ? undefined : c.query) ?? {};
          const query = async () => {
            requestId = undefined;
            path = side + ".query";
            hint =
              "Check the chart input and viewer permissions. Inspect the query run using the request ID when available.";
            const result = await client.queryChart(
              id,
              c.chart,
              filters,
              options,
            );
            requestId = result.execution?.requestId;
            return result;
          };
          return { s, draft, query };
        };
        const primary = await read(c.session, c.context);
        if (c.kind === "iframe") {
          path = "iframe";
          hint = "Check Chromium and the draft renderer.";
          const issue = await frameCheck(
            baseUrl,
            primary.s,
            id,
            c.chart,
            c.visible,
          );
          if (issue) failures.push({ ...issue, id: c.id, asset: c.asset });
          else passed++;
          continue;
        }
        const left = primary.s.context;
        const other =
          c.kind === "isolation"
            ? await read(c.otherSession, c.otherContext, "otherSession")
            : undefined;
        if (c.kind === "isolation" && other) {
          const right = other.s.context;
          if (
            other.draft?.draftId !== primary.draft?.draftId ||
            other.draft?.draftVersion !== primary.draft?.draftVersion
          )
            contextMismatch(
              "otherSession.draft",
              "Issue both viewers from the same draft ID and version.",
            );
          if (right.tenant === left.tenant)
            contextMismatch(
              "otherSession.context.tenant",
              "Use two distinct tenants for the shared business ID.",
            );
          for (const field of [
            "snapshot",
            "window",
            "grain",
            "currency",
            "timezone",
          ] as const)
            if (right[field] !== left[field])
              contextMismatch(
                "otherSession.context." + field,
                "Use matching reference data and reporting settings for both tenants.",
              );
          if (other.s.token === primary.s.token)
            contextMismatch(
              "otherSession",
              "Issue independent viewer grants for the two tenants.",
            );
          const a = tenantScope.safeParse(primary.draft?.tenantScope);
          const b = tenantScope.safeParse(other.draft?.tenantScope);
          if (!a.success || !b.success)
            contextMismatch(
              !a.success ? "session.tenantScope" : "otherSession.tenantScope",
              "Use a matching test service and a project preview with one equality on the configured tenant field.",
            );
          else if (
            a.data.dimension !== b.data.dimension ||
            a.data.member === b.data.member
          )
            contextMismatch(
              "otherSession.tenantScope",
              "Issue both project previews with the same tenant field and value type, and distinct tenant values.",
            );
          // Both sessions could return the same amount at the touching boundary.
          if (
            new Exact(c.expected)
              .minus(c.otherExpected)
              .abs()
              .lte(new Exact(c.tolerance ?? 0).times(2))
          )
            contextMismatch(
              "tolerance",
              "Use a shared business ID with independently verified totals whose allowed ranges do not overlap.",
            );
        }
        const result = await primary.query();
        let issue = checkResult(c, result, left.timezone);
        if (!issue && c.kind === "isolation" && other) {
          const otherResult = await other.query();
          issue = checkResult(
            { ...c, expected: c.otherExpected },
            otherResult,
            other.s.context.timezone,
          );
          const common = result.rows[0]?.[c.sharedId];
          if (
            !issue &&
            (common == null || common !== otherResult.rows[0]?.[c.sharedId])
          )
            issue = mismatch(
              "SHARED_ID",
              "rows.0." + c.sharedId,
              "same business ID",
              "different or missing",
              "Use the same business ID in both isolated tenants.",
            );
        }
        if (issue)
          failures.push({ ...issue, id: c.id, asset: c.asset, requestId });
        else passed++;
      } catch (e) {
        if (e instanceof ApiError) {
          requestId = e.requestId;
          if (e.status === 401 || e.status === 403)
            hint =
              "Check the viewer scope and parent origin. Renew the grant for this review if expired.";
          else if (e.status === 429)
            hint =
              "Wait for viewer quota or queue capacity, then retry the unchanged checks.";
        }
        failures.push({
          id: c.id,
          asset: c.asset,
          requestId,
          ...mismatch(
            reason,
            path,
            "comparable test data",
            reason === "CONTEXT_MISMATCH"
              ? "missing or inconsistent scope"
              : "unavailable",
            hint,
            2,
          ),
        });
      }
    }
    if (target && !draftChecks && !failures.length)
      failures.push({
        id: "suite",
        asset: "project",
        ...mismatch(
          "MISSING_DRAFT_TEST",
          "cases",
          "approved draft check",
          "published checks only",
          "Add a reviewed case for the draft before applying.",
          2,
        ),
      });
  } catch {
    const hints: Record<string, string> = {
      project: "Check the analytics directory and validate the project.",
      "acceptance.json":
        "Add the reviewed acceptance.json file and check its JSON syntax.",
      FLASHBOARD_TEST_CONTEXT:
        "Set FLASHBOARD_TEST_CONTEXT to a private JSON file with the current owner, mode 0600, expected references and viewer sessions.",
      map: "Check the environment and its project map. Run flashboard validate.",
    };
    return configuration(setup, hints[setup]!);
  }
  return report(passed, failures);
}
