import Database from "better-sqlite3";
import { test, expect } from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releaseFixture } from "../project-release-fixture.mjs";

test("G10: unresolved iframe blocks actual apply until the same reviewed preview renders again", async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop" ||
      !process.env.SQL_PYTHON ||
      process.env.DATA_EXECUTOR === "upstream",
    "Runs its own isolated Chromium with the native SQL fixture",
  );
  test.slow();
  const staticDir = await mkdtemp(join(tmpdir(), "fb-static-"));
  let f;
  try {
    await cp("apps/playground/dist", staticDir, { recursive: true });
    f = await releaseFixture("json", staticDir);
    const assertion = {
      id: "iframe-visible",
      asset: "dashboard.one",
      chart: "total",
      session: "primary",
      context: "fixture",
      kind: "iframe",
      visible: "240",
    };
    await writeFile(
      f.local("acceptance.json"),
      JSON.stringify({ version: 1, cases: [assertion] }),
    );
    const { sha256 } = await f.preview();
    const embedRuns = async () =>
      (await f.admin.listRuns()).runs.filter((r) => r.actor === "embed");
    const before = (await embedRuns()).length;
    expect((await f.cli(f.editor.token, ["test"])).passed).toBe(1);
    expect(await embedRuns()).toHaveLength(before + 1);
    // A title that contains the expected text cannot prove the metric rendered.
    await writeFile(
      f.local("acceptance.json"),
      JSON.stringify({
        version: 1,
        cases: [{ ...assertion, visible: "Largest sale" }],
      }),
    );
    const wrongText = await f.cli(f.editor.token, ["test"]).then(
      () => null,
      (error) => JSON.parse(error.stdout),
    );
    const requests = await embedRuns();
    expect(requests).toHaveLength(before + 2);
    expect(wrongText).toMatchObject({
      exitCode: 1,
      failures: [
        {
          reason: "IFRAME",
          actual: "expected value not visible",
          requestId: requests[0].requestId,
        },
      ],
    });
    expect(requests[0].requestId).not.toBe(requests[1].requestId);
    await writeFile(
      f.local("acceptance.json"),
      JSON.stringify({ version: 1, cases: [assertion] }),
    );
    const html = join(staticDir, "index.html");
    const original = await readFile(html);
    await writeFile(html, "<!doctype html><title>Renderer unavailable</title>");
    const publish = () =>
      f.cli(f.publisher.token, ["apply", "test", "review.json", sha256]);
    const failure = await publish().then(
      () => null,
      (e) => ({ code: e.code, report: JSON.parse(e.stdout) }),
    );
    expect(failure?.code).toBe(1);
    expect(failure?.report.failures[0]).toMatchObject({
      id: "iframe-visible",
      reason: "IFRAME",
      path: "iframe",
      actual: "no chart response",
    });
    expect(failure.report.failures[0]).not.toHaveProperty("requestId");
    expect(await embedRuns()).toHaveLength(before + 2);
    // Stale markup can contain all the expected text without running a query.
    await writeFile(
      html,
      `<!doctype html><div>Draft preview · Unpublished</div>
      <article data-chart-id="total"><div class="fb-metric">240</div></article>`,
    );
    await expect(publish()).rejects.toMatchObject({ code: 1 });
    expect(await embedRuns()).toHaveLength(before + 2);
    expect(await f.admin.listReleases()).toHaveLength(0);
    await writeFile(html, original);
    // A query failure is inconclusive, distinct from a wrong rendered value.
    const db = new Database(join(f.dir, "sales.db"));
    try {
      db.exec("ALTER TABLE sales RENAME TO unavailable_fixture");
      // apply checks the SQL dependencies earlier. Exercise the viewer directly
      // here so the failing query reaches the actual browser.
      const unavailable = await f.cli(f.editor.token, ["test"]).then(
        () => null,
        (e) => ({ code: e.code, report: JSON.parse(e.stdout) }),
      );
      const [failed] = await embedRuns();
      expect(failed.status).toBe("failed");
      expect(unavailable).toMatchObject({
        code: 2,
        report: {
          exitCode: 2,
          failures: [
            {
              reason: "IFRAME",
              actual: "chart query failed",
              requestId: failed.requestId,
            },
          ],
        },
      });
      expect(JSON.stringify(unavailable)).not.toMatch(
        /unavailable_fixture|SELECT|alpha|"240"/,
      );
      const preflight = await publish().then(
        () => null,
        (e) => JSON.parse(e.stderr).error,
      );
      expect(preflight.code).toBe("DATABASE_ERROR");
      expect(preflight.requestId).toBeTruthy();
      expect(preflight.requestId).not.toBe(failed.requestId);
      expect(await embedRuns()).toHaveLength(before + 3);
      expect(await f.admin.listReleases()).toHaveLength(0);
    } finally {
      db.exec("ALTER TABLE unavailable_fixture RENAME TO sales");
      db.close();
    }
    expect((await publish()).status).toBe("published");
    expect(await f.admin.listReleases()).toHaveLength(1);
  } finally {
    await f?.dispose();
    await rm(staticDir, { recursive: true, force: true });
  }
});
