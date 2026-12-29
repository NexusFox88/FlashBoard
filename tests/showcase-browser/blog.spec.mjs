import { test, expect } from "@playwright/test";

test("Engineering examples preserve the numbers behind each conclusion", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const example = page.getByRole("group", {
    name: "Interactive example",
    exact: true,
  });
  const select = async (label, expected) => {
    await example.getByRole("button", { name: label, exact: true }).click();
    await expect(example).toContainText(expected);
  };
  await page.goto("./blog/");
  await select("New call", "$20.86");
  await page
    .getByRole("link", { name: "Trace the extra charge", exact: false })
    .click();
  await expect(example).toContainText("$19.86");
  await select("Revision", "Withheld");
  await select("Replay", "$19.86");
  for (const [slug, label, value] of [
    [
      "tenant-safe-react-dashboard",
      "Switch to Ben",
      "Waiting for authorized orders",
    ],
    ["react-saas-mrr", "Pro", "$160.00"],
    ["react-cohort-retention", "Jan 26", "0%"],
    ["react-conversion-funnel", "Remove repeat", "25%"],
    ["react-echarts-table", /View as table/, "$2,600.00"],
  ]) {
    await page.goto("./learn/" + slug + "/");
    await select(label, value);
    if (slug === "tenant-safe-react-dashboard") {
      await expect(example).not.toContainText("$2,600");
      await select("Ben loaded", "$9,000");
      await select("Sign out", "Sign in to view orders");
    }
    if (slug === "react-echarts-table")
      await expect(example.getByRole("table")).toContainText("$1,400.00");
    if (slug === "react-cohort-retention") await select("Jan 19", "Pending");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      slug,
    ).toBe(true);
  }
  expect(errors).toEqual([]);
});
test("Readers without JavaScript can follow all six React recipes and examples", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
  try {
    await page.goto("./blog/");
    const urls = await page
      .locator("main .note-lead h2 a,main a.note-link")
      .evaluateAll((links) => links.map((a) => a.href));
    expect(new Set(urls).size).toBe(6);
    for (const url of urls) {
      await page.goto(url);
      await expect(page.locator("article h1")).toBeVisible();
      if (page.url().includes("react-echarts-table")) {
        await expect(
          page.locator(".aggregate-replay button").first(),
        ).toBeDisabled();
        await expect(page.locator(".aggregate-replay .reading")).toContainText(
          "1 total · +0",
        );
      }
      const snippet = page.locator("article .note-code pre");
      await expect(snippet).toBeVisible();
      if (
        page
          .url()
          .match(
            /react-(token-cost|saas-mrr|cohort-retention|conversion-funnel)\//,
          )
      ) {
        const href = await page
          .locator("article a[download]")
          .getAttribute("href");
        const res = await page.request.get(new URL(href, page.url()).href);
        expect(res.ok()).toBeTruthy();
        expect((await res.text()).trim()).toBe(
          (await snippet.textContent()).trim(),
        );
      }
      await expect(page.locator('article a[href="../../blog/"]')).toBeVisible();
    }
  } finally {
    await page.close();
  }
});

test("The query trace separates a renderer change from a new selection", async ({
  page,
}) => {
  await page.goto("./learn/react-echarts-table/");
  const replay = page.getByRole("group", { name: "Replay query counts" });
  for (const [name, value] of [
    ["Open", "1 total · +1"],
    ["Table", "1 total · +0"],
    ["US only", "2 total · +1"],
    ["Switch", "3 total · +1"],
  ]) {
    const control = replay.getByRole("button", { name, exact: true });
    await expect(control).toBeEnabled();
    await control.focus();
    await control.press("Enter");
    await expect(control).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".aggregate-replay .reading")).toContainText(
      value,
    );
  }
});

test("Bilingual embedded BI comparison works without client scripts", async ({
  browser,
  baseURL,
}, testInfo) => {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    baseURL,
    viewport: testInfo.project.use.viewport,
  });
  try {
    await page.goto("./blog/");
    await page
      .getByRole("link", { name: "Can a coding agent create a dashboard?" })
      .click();
    for (const language of ["en", "zh-Hans"]) {
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(page.locator("main h1")).toBeVisible();
      await expect(page.locator("tbody tr")).toHaveCount(3);
      for (const row of await page.locator("tbody tr").all()) {
        await expect(row.locator("td")).toHaveText([
          "$4,000US $2,600",
          "$9,000US $8,000",
        ]);
      }
      await expect(page.locator("details pre")).toContainText(
        "GROUP BY tenant",
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.locator(".bi-byline a").click();
    }
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  } finally {
    await page.close();
  }
});
