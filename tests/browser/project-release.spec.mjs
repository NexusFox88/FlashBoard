import { test, expect } from "@playwright/test";
import { releaseFixture } from "../project-release-fixture.mjs";

test("G09: private iframe stays separate from live, then publish and restore in the application", async ({
  page,
}) => {
  test.skip(
    !process.env.SQL_PYTHON || process.env.DATA_EXECUTOR === "upstream",
    "Requires the local SQL compiler and native SQLite test connection",
  );
  const f = await releaseFixture();
  try {
    const { admin, policy, boards, publisher, cli } = f;
    const receipt = await f.preview();
    const live = () => admin.createEmbed(boards[0].id, policy);
    await page.goto(f.baseUrl + "/health");
    const mount = async (id, session) => {
      await page.evaluate(
        ({ id, url }) => {
          document.getElementById(id)?.remove();
          const frame = document.createElement("iframe");
          frame.id = id;
          frame.style.cssText =
            "display:block;width:100%;height:640px;border:0";
          frame.src = url;
          document.body.appendChild(frame);
        },
        { id, url: session.url },
      );
      return page.frameLocator("#" + id);
    };
    const check = async (frame, amount, label) => {
      const tile = frame.locator("article").filter({ hasText: label });
      await expect(tile).toContainText(String(amount));
      await expect(tile).not.toContainText(/99,?999|199,?998/);
    };
    const old = await mount("live", await live());
    await check(old, 150, "Sales total");
    const preview = await mount("draft", await f.session());
    await expect(
      preview.getByText("Draft preview · v1 · Unpublished"),
    ).toBeVisible();
    await check(preview, 240, "Largest sale");
    await check(old, 150, "Sales total");
    const args = ["test", "review.json", receipt.sha256];
    expect((await cli(publisher.token, ["apply", ...args])).status).toBe(
      "published",
    );
    const next = await mount("live", await live());
    await check(next, 240, "Largest sale");
    expect((await cli(publisher.token, ["rollback", ...args])).status).toBe(
      "rolledBack",
    );
    await check(await mount("live", await live()), 150, "Sales total");
  } finally {
    await f.dispose();
  }
});
