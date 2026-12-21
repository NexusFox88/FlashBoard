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
    expect((await f.cli(f.editor.token, ["test"])).passed).toBe(1);
    // A title that contains the expected text cannot prove the metric rendered.
    await writeFile(
      f.local("acceptance.json"),
      JSON.stringify({
        version: 1,
        cases: [{ ...assertion, visible: "Largest sale" }],
      }),
    );
    await expect(f.cli(f.editor.token, ["test"])).rejects.toMatchObject({
      code: 1,
    });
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
    });
    expect(await f.admin.listReleases()).toHaveLength(0);
    await writeFile(html, original);
    expect((await publish()).status).toBe("published");
    expect(await f.admin.listReleases()).toHaveLength(1);
  } finally {
    await f?.dispose();
    await rm(staticDir, { recursive: true, force: true });
  }
});
