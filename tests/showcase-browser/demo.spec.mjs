import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
test("visitor can try a real iframe, filter revenue and download CSV without setup", async ({
  page,
}) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "No extra server.",
  );
  await page
    .locator(".home-resources")
    .getByRole("link", { name: "Live demo" })
    .click();
  const frame = page.frameLocator("iframe");
  const revenue = frame.locator("article").filter({
    has: frame.getByRole("heading", { name: "Revenue · USD", exact: true }),
  });
  await expect(revenue).toContainText("280,200");
  const footer = revenue.locator("footer");
  await expect(footer).toHaveCSS("padding-bottom", "0px");
  const csvButton = footer.getByRole("button", { name: /Download CSV/ });
  await expect(csvButton).toHaveCSS("white-space", "nowrap");
  await frame.getByRole("textbox", { name: "Country · try US" }).fill("US");
  await expect(revenue).toContainText("105,900");
  const chart = frame.locator("article").filter({
    has: frame.getByRole("heading", {
      name: "Where revenue comes from",
      exact: true,
    }),
  });
  await chart.getByRole("button", { name: "View data" }).click();
  await expect(chart.getByRole("table")).toContainText("US");
  const downloading = page.waitForEvent("download");
  await chart
    .getByRole("button", { name: "Download CSV for Where revenue comes from" })
    .click();
  const download = await downloading;
  expect(await readFile(await download.path(), "utf8")).toBe(
    '"country","revenue"\r\n"US","105900"\r\n',
  );
  await frame.getByRole("button", { name: "Clear filters" }).click();
  await expect(revenue).toContainText("280,200");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("the pre-rendered chart hydrates, filters and resets without errors", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto("./");
  const market = page.getByRole("complementary", {
    name: "Sample revenue by market",
  });
  await expect(market).toContainText("$280,200");
  const hint = page.locator(".caption");
  await expect(hint).toContainText("Select United States");
  await market.getByRole("button", { name: "US", exact: true }).click();
  await expect(hint).toContainText("Export the US rows");
  await expect(market).toContainText("$105,900");
  await market.getByRole("button", { name: "All", exact: true }).click();
  await expect(market).toContainText("$280,200");
  expect(errors).toEqual([]);
});
test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the product, installation and guides remain readable", async ({
    page,
  }) => {
    await page.goto("./");
    await expect(page.locator("main")).toContainText("Claude Code");
    await expect(page.locator("#codex video")).toHaveAttribute("controls", "");
    await expect(page.locator("main")).toContainText("npx skills add");
    const skill = page.locator('[data-method="skill"]');
    const cli = page.locator('[data-method="cli"]');
    await expect(skill).toBeVisible();
    await expect(skill).toContainText("npx skills list");
    await expect(cli).toBeHidden();
    await page.getByRole("radio", { name: "CLI only" }).check();
    await expect(cli).toBeVisible();
    await expect(skill).toBeHidden();
    await expect(cli).toContainText("npx --no-install flashboard doctor");
    await expect(
      cli.getByRole("link", { name: "CLI environment" }),
    ).toHaveAttribute("href", "https://flashboard.mintlify.app/cli-workflow");
    await page.getByRole("link", { name: "Start building" }).click();
    await expect(page.locator("#start")).toBeInViewport();
    await page.getByText("Try sample orders locally").click();
    await expect(page.locator("#start details code")).toBeVisible();
    const links = await page
      .locator("#guides a")
      .evaluateAll((nodes) => nodes.map((a) => a.href));
    expect(links).toHaveLength(13);
    const home = page.url();
    await page.goto("about:blank");
    for (const url of [home, ...links]) {
      expect((await page.goto(url)).status()).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("main h2").first()).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  });
});

test("the selected quarter and market match the chart, CSV, iframe and return trip", async ({
  page,
}) => {
  await page.goto("./");
  const preview = page.getByRole("complementary", {
    name: "Sample revenue by market",
  });
  const graph = page.getByRole("slider", { name: "Inspect revenue by date" });
  await expect(graph).toHaveAttribute("max", "11");
  const href = await page
    .getByRole("link", { name: "Export revenue CSV" })
    .getAttribute("href");
  const periods = decodeURIComponent(href.slice(href.indexOf(",") + 1))
    .trim()
    .split("\r\n")
    .slice(1);
  expect(periods).toHaveLength(6 * 4 * 4);
  // The overview groups two periods for four markets per bar. Match both
  // ends of the year-to-date series and February against the detailed CSV.
  await graph.focus();
  for (let i = 0; i < 12; i++) {
    if (i) await graph.press("ArrowRight");
    const amount = periods
      .slice(i * 8, i * 8 + 8)
      .reduce((total, row) => total + Number(row.split(",")[3]), 0);
    const label = await graph.getAttribute("aria-valuetext");
    expect(label).toMatch(i % 2 ? / 15–(28|30|31) / : / 1–14 /);
    expect(label).toContain("$" + amount.toLocaleString("en-US"));
    if (i === 3) expect(label).toContain("Feb 15–28");
  }
  await expect(preview).toContainText("90.1%");
  const range = page.getByRole("combobox", { name: "Date range" });
  await range.selectOption({ label: "Apr – Jun 2026" });
  await preview.getByRole("button", { name: "US", exact: true }).click();
  await expect(preview).toContainText("$62,400");
  await graph.focus();
  await graph.press("End");
  await expect(graph).toHaveAttribute("aria-valuetext", /^Jun 22–30 \$/);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export revenue CSV" }).click();
  const data = await readFile(await (await download).path(), "utf8");
  const rows = data
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((row) => row.split(","));
  expect(rows.length).toBe(12);
  expect(
    rows.every(
      ([month, , country]) => /^2026-0[456]$/.test(month) && country === "US",
    ),
  ).toBe(true);
  expect(rows.reduce((total, row) => total + Number(row[3]), 0)).toBe(62400);
  await page.getByRole("button", { name: "Open full dashboard" }).click();
  const frame = page.frameLocator("iframe");
  const country = frame.getByRole("textbox", { name: "Country · try US" });
  await expect(country).toHaveValue("US");
  await expect(frame.locator("article").first()).toContainText("62,400");
  await country.fill("UK");
  await expect(frame.locator("article").first()).toContainText("39,300");
  await expect(page.getByRole("link", { name: "Full screen" })).toHaveAttribute(
    "href",
    /country=UK/,
  );
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(
    preview.getByRole("button", { name: "UK", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(range).toHaveValue("2");
  await expect(preview.locator(".amount")).toContainText("$39,300");
});

test("menu, guides and installation remain usable at narrow widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 670 });
  await page.goto("./");
  await page.getByLabel("Menu", { exact: true }).click();
  await page.getByRole("link", { name: "Guides", exact: true }).click();
  await page.locator("#guides a").first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Revoke access to a multi-tenant dashboard",
  );
  await page.getByLabel("Menu", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Live demo" })).toBeVisible();
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page.locator("#start .instructions:visible code")).toContainText(
    "npx skills add",
  );
  await expect(page.locator("main")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("the skill and agent brief copy independently", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("./");
  await page.getByRole("link", { name: "Build with an agent" }).click();
  await expect(page.locator("#agent")).toBeInViewport();
  await page.getByRole("button", { name: "Copy command" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "npx skills add NexusFox88/FlashBoard --skill flashboard",
  );
  await page.getByRole("button", { name: "Copy prompt" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "Keep credentials on the server.",
  );
  await page.getByRole("radio", { name: "CLI only" }).check();
  await page.getByRole("button", { name: "Copy command" }).click();
  const cliInstall = await page.evaluate(() => navigator.clipboard.readText());
  expect(cliInstall).toMatch(/^npm install @flash_board\/cli@\d+\.\d+\.\d+$/);
  await page.getByRole("button", { name: "Copy prompt" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "CLI without a Skill",
  );
  await page.getByRole("link", { name: "Build with an agent" }).click();
  await expect(page.getByRole("radio", { name: "Agent Skill" })).toBeChecked();
  await expect(page.locator(".instructions:visible")).toContainText(
    "npx skills list",
  );
  const sample = page.locator("#start details");
  await sample.locator("summary").press("Enter");
  await expect(sample).toContainText("$2,600");
  await sample.getByRole("button", { name: "Copy sample commands" }).click();
  const commands = await page.evaluate(() => navigator.clipboard.readText());
  expect(commands).toBe(await sample.locator("code").textContent());
  expect(commands.split("\n").slice(1)).toEqual([
    "cd analytics-demo/host",
    "npm start",
  ]);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize().width);
});

test("Codex walkthrough loads on demand, plays and seeks to the iframe chapter", async ({
  page,
}) => {
  const requests = [];
  page.on("request", (request) => {
    if (/\/codex\.(mp4|webm)$/.test(request.url()))
      requests.push(request.url());
  });
  await page.goto("./");
  if (page.viewportSize().width <= 760)
    await page.getByLabel("Menu", { exact: true }).click();
  await page.getByRole("link", { name: "Watch Codex" }).click();
  await expect(page).toHaveURL(/#codex$/);
  const film = page.locator("#codex");
  const video = film.locator("video");
  const play = film.getByRole("button", { name: "Play Codex walkthrough" });
  await expect(play).toBeVisible();
  await expect(video).toHaveAttribute("preload", "none");
  expect(requests).toEqual([]);
  if (page.viewportSize().width > 760) {
    await play.click();
    await expect
      .poll(() => video.evaluate((v) => v.currentTime))
      .toBeGreaterThan(0);
  }
  const embed = film.getByRole("button", { name: /Embed the iframe/ });
  await embed.click();
  await expect(embed).toHaveAttribute("aria-current", "step");
  await expect
    .poll(() => video.evaluate((v) => v.currentTime))
    .toBeGreaterThan(17);
  expect(
    await video.evaluate((v) => [
      v.videoWidth,
      v.videoHeight,
      Math.round(v.duration),
      v.paused,
    ]),
  ).toEqual([1600, 900, 40, false]);
  await video.evaluate((v) => {
    v.pause();
    v.textTracks[0].mode = "hidden";
  });
  await expect
    .poll(() => video.evaluate((v) => v.textTracks[0].activeCues?.[0]?.text))
    .toContain("iframe");
  await film.getByText("How this run worked").click();
  await expect(film.getByText(/804 orders/)).toBeVisible();
});

test("a failed MP4 request falls back to WebM", async ({ page }) => {
  await page.route("**/codex.mp4", (route) => route.abort());
  await page.goto("./");
  const film = page.locator("#codex");
  await film.getByRole("button", { name: "Play Codex walkthrough" }).click();
  const video = film.locator("video");
  await expect
    .poll(() => video.evaluate((v) => v.currentTime))
    .toBeGreaterThan(0);
  expect(await video.evaluate((v) => v.currentSrc)).toMatch(/codex\.webm$/);
  await expect(film.getByRole("status")).toHaveCount(0);
});

for (const mode of ["multi-tenant", "react-embedded"]) {
  test(
    mode + " guide plays the captioned case and links the runnable app",
    async ({ page }) => {
      await page.goto("./");
      await page.locator('#guides a[href*="' + mode + '"]').click();
      const video = page.locator("#watch video");
      await expect(video).toHaveAttribute("preload", "none");
      await expect(video).toHaveJSProperty("paused", true);
      await video.evaluate(async (v) => {
        v.textTracks[0].mode = "hidden";
        await v.play();
      });
      await expect
        .poll(() => video.evaluate((v) => v.currentTime))
        .toBeGreaterThan(0);
      await expect
        .poll(() => video.evaluate((v) => v.textTracks[0].cues?.length))
        .toBe(4);
      const dimensions = await video.evaluate((v) => {
        v.pause();
        return [v.videoWidth, v.videoHeight, Math.round(v.duration)];
      });
      expect(dimensions).toEqual([1600, 900, 18]);
      await page.locator('a[href="#run"]').click();
      await expect(page.locator("#run a[download]")).toBeInViewport();
    },
  );
  test(
    mode + " case filters orders and resets on tenant switch",
    async ({ page }) => {
      await page.goto("./");
      await page.locator('#guides a[href*="' + mode + '"]').click();
      const sample = page.locator("#order-sample");
      await expect(sample).toContainText("$4,000");
      const chart = mode === "react-embedded";
      if (chart) {
        await expect(sample.locator("article")).toHaveCount(1);
        await expect(page.locator("iframe")).toHaveCount(0);
        await expect(sample).toContainText("2 rows returned");
      }
      await sample.getByLabel("US only").check();
      await expect(sample).toContainText("$2,600");
      if (chart) {
        await expect(sample).toContainText("1 row returned");
        await sample.getByRole("button", { name: "View data" }).click();
        await expect(sample.getByRole("table")).toContainText("US");
      } else {
        const wait = page.waitForEvent("download");
        await sample.getByRole("link", { name: /Export CSV/ }).click();
        expect(await readFile(await (await wait).path(), "utf8")).toBe(
          "id,tenant_id,country,revenue\r\n1,acme,US,1200\r\n3,acme,US,1400\r\n",
        );
      }
      await sample.getByRole("button", { name: "Beta", exact: true }).click();
      await expect(sample).toContainText("$9,000");
      await expect(sample.getByLabel("US only")).not.toBeChecked();
      if (chart) await expect(sample).toContainText("1 row returned");
      else await expect(sample.getByRole("table")).toContainText("#5");
      await expect(sample).not.toContainText("$2,600");
      await sample.getByRole("button", { name: "Acme", exact: true }).click();
      await expect(sample).toContainText("$4,000");
      await expect(sample).not.toContainText("$9,000");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    },
  );
}

test("tenant controls only accept changes once the sample script is ready", async ({
  page,
}) => {
  await page.goto("./");
  const gate = Promise.withResolvers();
  await page.route(/\/order-sample-[^/]+\.js$/, async (route) => {
    await gate.promise;
    await route.continue();
  });
  await page.locator('#guides a[href*="multi-tenant"]').click();
  const sample = page.locator("#order-sample");
  const filter = sample.getByLabel("US only");
  try {
    await expect(sample.getByRole("table")).toContainText("#1");
    await expect(filter).toBeDisabled();
    await expect(sample.getByRole("button", { name: "Beta" })).toBeDisabled();
  } finally {
    gate.resolve();
  }
  await filter.check();
  await expect(sample).toContainText("$2,600");
});

test("replay one metric change across the home page and Git guide", async ({
  page,
}) => {
  await page.goto("./");
  const review = page.locator("#review");
  const follow = async (root) => {
    await expect(root.locator(".patch")).toContainText("gross");
    await expect(root.locator(".patch")).toContainText("net");
    for (const [stage, value] of [
      ["Live", "$4,000"],
      ["Draft", "$3,700"],
      ["Published", "$3,700"],
      ["Rollback", "$4,000"],
    ]) {
      const button = root.getByRole("button", { name: stage, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(root.locator(".replay-values strong")).toHaveText([
        value,
        value,
      ]);
      if (stage === "Draft")
        await expect(root.locator(".replay-note")).toContainText("$4,000");
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  };
  await follow(review);
  await review.locator("summary").click();
  await expect(review.locator("video")).toBeVisible();
  await expect(
    review.getByRole("link", { name: "require an independent check" }),
  ).toHaveAttribute(
    "href",
    "https://flashboard.mintlify.app/releases#require-independent-verification-on-the-server",
  );
  await review.getByRole("link", { name: /Run the example/ }).click();
  await follow(page.locator("#metric-review"));
  const video = page.locator("#watch video");
  await expect(video).toHaveAttribute("preload", "none");
  await video.evaluate(async (v) => {
    v.textTracks[0].mode = "hidden";
    await v.play();
  });
  await expect
    .poll(() => video.evaluate((v) => v.currentTime))
    .toBeGreaterThan(0);
  await expect
    .poll(() => video.evaluate((v) => v.textTracks[0].cues?.length))
    .toBe(6);
  expect(
    await video.evaluate((v) => {
      v.pause();
      return [v.videoWidth, v.videoHeight, Math.round(v.duration)];
    }),
  ).toEqual([1600, 900, 30]);
  await expect(page.locator("#run a[download]")).toHaveAttribute(
    "href",
    /reviewed-metrics\.tar\.gz$/,
  );
});

test("engineering comparison exposes the measured run, film and source", async ({
  page,
}) => {
  await page.goto("./");
  await page.locator('#guides a[href*="build-vs-embed"]').click();
  const table = page.locator("#results table").first();
  await expect(table).toContainText("95");
  await expect(table).toContainText("171");
  await page.locator("#results summary").click();
  await expect(page.locator("#results details table")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const video = page.locator("#watch video");
  await expect(video).toHaveAttribute("preload", "none");
  await video.evaluate(async (v) => {
    v.textTracks[0].mode = "hidden";
    await v.play();
  });
  await expect
    .poll(() => video.evaluate((v) => v.currentTime))
    .toBeGreaterThan(0);
  await expect
    .poll(() => video.evaluate((v) => v.textTracks[0].cues?.length))
    .toBe(6);
  expect(
    await video.evaluate((v) => {
      v.pause();
      return [v.videoWidth, v.videoHeight, Math.round(v.duration)];
    }),
  ).toEqual([1600, 900, 36]);
  await expect(page.locator("#run a[download]")).toHaveAttribute(
    "href",
    /build-vs-embed\.tar\.gz$/,
  );
  await expect(page.locator('#run a[href$="/issues/3"]')).toHaveCount(1);
  await expect(
    page
      .locator("#run")
      .getByRole("link", { name: /Next.js example in GitHub Actions/ }),
  ).toHaveAttribute(
    "href",
    "https://github.com/NexusFox88/nextjs-ai-usage-dashboard#try-the-dashboard-on-github",
  );
});

test("MCP guide filters illustrative orders and offers four installation paths", async ({
  page,
}) => {
  await page.goto("./");
  await page.locator('#guides a[href*="embedded-analytics-mcp"]').click();
  const market = page.getByRole("group", { name: "Sample market" });
  for (const [name, total] of [
    ["US", "$2,600"],
    ["GB", "$1,400"],
    ["All", "$4,000"],
  ]) {
    await market.getByRole("button", { name, exact: true }).click();
    await expect(page.locator(".mcp-pair strong")).toHaveText(total);
  }
  await expect(page.locator("#plugin code")).toContainText(
    "/plugin install flashboard@flashboard-tools",
  );
  await page.locator("#connect details summary").last().click();
  const config = JSON.parse(
    await page.locator("#connect details code").last().innerText(),
  );
  expect(config.mcpServers.flashboard.args.at(-1)).toBe("mcp");
  const tasks = page.locator("#skills details");
  await expect(tasks).toHaveCount(4);
  for (const task of await tasks.all()) {
    await task.locator("summary").click();
    const slug = (await task.locator("a").getAttribute("href"))
      .split("/")
      .at(-1);
    await expect(task.locator("code")).toHaveText(
      "npx skills add NexusFox88/FlashBoard --skill " + slug,
    );
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

for (const slug of [
  "nextjs-postgres-embedded-analytics",
  "headless-embedded-analytics",
]) {
  test(
    slug + " shows verifiable totals with source and download",
    async ({ page }) => {
      await page.goto("./" + slug + "/");
      await expect(
        page.getByRole("link", { name: "Next.js SaaS Starter integration" }),
      ).toHaveAttribute(
        "href",
        "https://github.com/NexusFox88/saas-starter/tree/flashboard-activity",
      );
      const api = slug.startsWith("headless")
        ? "query-analytics"
        : "agent-embedding";
      await expect(
        page.locator('.case-links a[href$="/' + api + '"]'),
      ).toBeVisible();
      await expect(page.locator(".case-data")).toContainText(
        api === "query-analytics" ? "0 SQL aggregates" : "0 of 7",
      );
      const card = page.locator(".receipt");
      await expect(card.locator("output")).toHaveText("$4,000");
      const chart = card.getByRole("img").locator("svg");
      await expect(chart).toBeVisible();
      const requests = [];
      page.on("request", (r) => {
        if (["xhr", "fetch"].includes(r.resourceType())) requests.push(r.url());
      });
      await card.getByRole("button", { name: "Recharts", exact: true }).click();
      await expect(
        card.locator('[data-library="recharts"] svg').first(),
      ).toBeVisible();
      await card.getByRole("button", { name: "ECharts", exact: true }).click();
      await expect(chart).toBeVisible();
      const toggle = card.getByRole("button", { name: /View as table/ });
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect(chart).toHaveCount(0);
      await expect(card.getByRole("table")).toHaveAccessibleName(
        "Revenue by country",
      );
      await expect(card.getByRole("cell", { name: "$2,600" })).toBeVisible();
      await card.getByRole("combobox").selectOption("US");
      await expect(card.locator("output")).toHaveText("$2,600");
      await expect(card.locator("tbody tr")).toHaveCount(1);
      await card.getByRole("button", { name: "Beta" }).click();
      await expect(card.locator("output")).toHaveText("$9,000");
      await expect(card.getByRole("combobox")).toHaveValue("");
      await expect(card).toContainText("$5,200");
      await expect(card).not.toContainText("$2,600");
      await card.getByRole("button", { name: /View as chart/ }).click();
      await expect(chart).toBeVisible();
      await expect(chart).toContainText("$5,200");
      expect(requests).toEqual([]);
      await expect(page.locator("#install-chart a").first()).toHaveAttribute(
        "href",
        "../r/result-switch.json",
      );
      await expect(page.locator("#run a[download]")).toHaveAttribute(
        "href",
        "../next-postgres.tar.gz",
      );
      await expect(
        page.getByText("View source", { exact: false }),
      ).toHaveAttribute("href", /examples\/next-postgres$/);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    },
  );
}
for (const slug of [
  "supabase-embedded-analytics",
  "recharts-embedded-dashboard",
  "shadcn-dashboard-template",
]) {
  test(
    slug + " shares the working shadcn/ui preview and downloadable project",
    async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("./" + slug + "/");
      const frame = page.frameLocator(".studio-sample");
      await page.locator(".studio-sample").scrollIntoViewIfNeeded();
      await expect(frame.locator("output")).toHaveText("$4,000");
      await expect(frame.locator(".recharts-rectangle").first()).toBeVisible();
      await frame.getByRole("button", { name: "US", exact: true }).click();
      await expect(frame.locator("output")).toHaveText("$2,600");
      await frame.getByRole("button", { name: "Table", exact: true }).click();
      await expect(frame.locator("tbody tr")).toHaveCount(6);
      await frame.getByLabel("Sample team").selectOption("beta");
      await expect(frame.locator("output")).toHaveText("$9,000");
      await expect(frame.locator(".recharts-rectangle").first()).toBeVisible();
      await expect(page.locator("#run a[download]")).toHaveAttribute(
        "href",
        "../supabase.tar.gz",
      );
      expect(
        await frame
          .locator("body")
          .evaluate((body) => body.scrollWidth <= body.clientWidth),
      ).toBe(true);
      expect(errors).toEqual([]);
    },
  );
}
test("embedded BI comparison gives source links and review criteria", async ({
  page,
}) => {
  await page.goto("./open-source-embedded-analytics/");
  await expect(page.locator("#comparison tbody tr")).toHaveCount(3);
  await expect(page.getByRole("link", { name: "modular SDK" })).toHaveAttribute(
    "href",
    /^https:\/\/www.metabase.com\//,
  );
  await expect(
    page.getByRole("link", { name: "Superset embedding" }),
  ).toHaveAttribute("href", /^https:\/\/superset.apache.org\//);
});

test("tab icon keeps a transparent canvas at browser sizes", async ({
  page,
}) => {
  await page.goto("./");
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    const transparent = await page
      .locator('link[rel="icon"]')
      .evaluate(async (link) => {
        const icon = new Image();
        icon.src = link.href;
        await icon.decode();
        return [16, 32].every((size) => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = size;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(icon, 0, 0, size, size);
          const alpha = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
          const end = size - 1;
          return (
            alpha(0, 0) === 0 &&
            alpha(end, 0) === 0 &&
            alpha(0, end) === 0 &&
            alpha(end, end) === 0 &&
            alpha(size / 2, size / 8) > 200
          );
        });
      });
    expect(transparent).toBe(true);
  }
});

test("a visitor can play the refund case, compare both tenants and locate a request", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  await page.locator(".guard-link").click();
  await expect(page).toHaveURL(/#refunds$/);
  const movie = page.locator("#refunds video");
  await expect(movie).toHaveAttribute("preload", "none");
  await page.getByRole("button", { name: /Request ID/ }).click();
  await expect
    .poll(() => movie.evaluate((v) => v.currentTime))
    .toBeGreaterThan(48);
  await movie.evaluate((v) => v.pause());
  await page.getByRole("link", { name: /Run the refund test/ }).click();
  await expect(page).toHaveURL(/testing-embedded-analytics\/$/);
  const values = page.locator(".guard-values");
  for (const [label, a, b] of [
    ["All refunds", "1,120", "455"],
    ["Settled only", "1,130", "460"],
    ["Published", "1,130", "460"],
    ["Rollback", "1,200", "460"],
  ]) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(values).toContainText("$" + a);
    await expect(values).toContainText("$" + b);
  }
  await expect(page.locator("#ci + p + pre")).toContainText(
    "--test-reporter=junit",
  );
  await expect(
    page.getByRole("link", { name: "Subscribe via Atom" }),
  ).toHaveAttribute(
    "href",
    "https://nexusfox88.github.io/FlashBoard/cases.atom",
  );
  await page.locator("#run a[href*='observability']").click();
  await expect(page.locator("#resume")).toContainText("OPERATIONS_GAP");
  await expect(page.locator("#run pre")).toContainText("0.8.1-native");
  expect(errors).toEqual([]);
});

test("choose a starting point and open an example in two steps", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("link", { name: "Start building" }).press("Enter");
  await expect(page).toHaveURL(/#start$/);
  const routes = page.locator("#start .route-list");
  await expect(routes.getByRole("heading")).toHaveCount(3);
  await expect(routes).not.toContainText(/Studio|remote MCP|marketplace/i);
  const urls = await routes
    .getByRole("link")
    .evaluateAll((links) => links.map((a) => a.href));
  expect(urls.length).toBeGreaterThanOrEqual(9);
  await routes.getByRole("link", { name: "Switch tenants" }).press("Enter");
  await expect(page).toHaveURL(/multi-tenant-analytics\/#example$/);
  await expect(page.locator("#order-sample")).toContainText("$4,000");
  await expect(page.locator("#example")).toBeInViewport();
  await page.reload();
  await expect(page.locator("#example")).toBeInViewport();
  for (const url of urls) {
    await page.goto("about:blank");
    const { hash } = new URL(url);
    expect(hash).toBeTruthy();
    expect((await page.goto(url)).ok(), url).toBeTruthy();
    await expect(page.locator(hash), url).toBeVisible();
    await expect(
      page.locator(hash).locator("button, code, a, input").first(),
      url,
    ).toBeAttached();
  }
});
test("keyboard users can copy sample commands when clipboard access is denied", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("blocked");
        },
      },
    }),
  );
  await page.goto("./#start");
  const local = page.locator("#start details");
  await local.locator("summary").press("Enter");
  await expect(local).toContainText("Node.js 22.20+");
  await expect(local).toContainText("docker compose down");
  await local
    .getByRole("button", { name: "Copy sample commands" })
    .press("Enter");
  await expect(local.getByRole("status")).toContainText("Selected");
  expect(await page.evaluate(() => window.getSelection().toString())).toBe(
    await local.locator("code").textContent(),
  );
});

test("an existing app can preview a chart from the homepage and play the walkthrough", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./#start");
  await page.getByRole("link", { name: "Add to Next.js or Vite" }).click();
  await expect(page).toHaveURL(
    /nextjs-postgres-embedded-analytics\/#existing-app$/,
  );
  const entry = page.locator("#existing-app");
  await expect(entry.locator("pre")).toContainText(
    "@flash_board/cli@0.8.2 add chart --demo",
  );
  await expect(
    entry.getByRole("link", { name: /Drizzle or Prisma/ }),
  ).toHaveAttribute("href", "../nextjs-embedded-analytics/");
  await expect(
    entry.getByRole("link", { name: /dashboard sandbox/ }),
  ).toHaveAttribute("href", "../sdk-sandbox/");
  await expect(
    entry.getByRole("link", { name: /Apply the plan/ }),
  ).toHaveAttribute("href", /cli-workflow#add-analytics-to-an-existing-app$/);
  const video = entry.locator("video");
  await expect(video).toHaveJSProperty("paused", true);
  await expect(video.locator('track[kind="captions"]')).toHaveCount(1);
  const duration = await video.evaluate(async (v) => {
    await v.play();
    v.pause();
    return v.duration;
  });
  expect(duration).toBeCloseTo(38, 0);
  await entry.locator("summary").click();
  await expect(entry).toContainText("$2,600");
  await expect(entry).toContainText("401");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
