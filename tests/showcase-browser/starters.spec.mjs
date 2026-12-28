import { test, expect } from "@playwright/test";
test("Downloadable dashboards use the same fixtures as the live examples", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const [id, first, button, next] of [
    ["saas-revenue", "$2,620", "Pro", "$1,380"],
    ["product-analytics", "Pending", "Jan 26", "0 · 0%"],
    ["ai-usage", "$19.86", "Swift", "2,770,000 units"],
    ["customer-portal", "$4,000", "US", "2 orders"],
  ]) {
    await page.goto("./templates/" + id + "/");
    const report = page.locator("fieldset.fs-report");
    await expect(report).toContainText(first);
    await report.getByRole("button", { name: button, exact: true }).click();
    await expect(report).toContainText(next);
    if (id === "ai-usage") {
      await expect(report).toContainText(
        "2,300,000 input · 470,000 output tokens",
      );
      await expect(report).toContainText("$8.36");
    }
    await report.getByRole("button", { name: "Dark mode" }).click();
    await expect(report).toHaveAttribute("data-theme", "dark");
    await expect(page.locator('a[href="project.tar.gz"]')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (id === "saas-revenue" || id === "ai-usage") {
      await report.locator("summary").press("Enter");
      await expect(report.locator("details table")).toContainText(
        id === "ai-usage" ? "$2.76" : "$1,540",
      );
    }
    if (id === "customer-portal") {
      await report.getByRole("button", { name: /View details/ }).press("Enter");
      const dialog = report.getByRole("dialog");
      await expect(dialog).toContainText("$1,600");
      await expect(dialog).not.toContainText("$1,400");
      await page.keyboard.press("Escape");
      await report.getByRole("button", { name: "Ben" }).click();
      await expect(report).toContainText("$9,000");
      await expect(
        report.getByRole("button", { name: "Export unavailable" }),
      ).toBeDisabled();
    }
  }
  expect(errors).toEqual([]);
});
test("Changing scopes clears filters and hides late responses", async ({
  page,
}) => {
  await page.goto("./templates/customer-portal/");
  const report = page.locator("fieldset.fs-report");
  const button = (name) => report.getByRole("button", { name, exact: true });
  await button("US").click();
  await expect(report).toContainText("$2,600");
  const delay = report.getByLabel("Pause responses");
  await delay.check();
  await button("Ben").click();
  await expect(report).toContainText("Waiting for authorized orders");
  await expect(report).not.toContainText("$2,600");
  await expect(
    report.getByRole("button", { name: /View details/ }),
  ).toHaveCount(0);
  await delay.uncheck();
  await expect(report).toContainText("$9,000");
  await button("Sign out").click();
  await expect(report).toContainText("Sign in to view orders");
  await expect(report).not.toContainText("$9,000");
  await button("Sign in").click();
  await expect(report).toContainText("$9,000");
});

test("Workshop tasks expose code and verification without changing the preview", async ({
  page,
}) => {
  for (const [route, area, task] of [
    ["templates/ai-usage", ".fs-pick", "AI SDK"],
    ["templates/customer-portal", ".fs-row .fs-pick", "403"],
    ["testing-embedded-analytics", ".guard-options", "pending"],
  ]) {
    await page.goto("./" + route + "/#workshop");
    const lab = page.locator("#workshop");
    const toggle = lab.getByRole("button", { name: "Highlight component" });
    await toggle.press("Enter");
    await expect(lab.locator(area).first()).toHaveCSS("outline-style", "solid");
    await lab.getByRole("button", { name: "Hide highlight" }).click();
    await expect(lab.locator(".lab-hint")).toHaveCount(0);
    await lab.locator("summary").last().press("Enter");
    await expect(lab.locator(".lab-grid")).toContainText(task);
    const hosted = lab.getByRole("link", { name: "Run in GitHub Actions" });
    if (route === "templates/ai-usage") {
      await expect(hosted).toBeVisible();
      await expect(hosted).toHaveAttribute(
        "href",
        "https://github.com/NexusFox88/nextjs-ai-usage-dashboard#try-the-dashboard-on-github",
      );
    } else {
      await expect(hosted).toHaveCount(0);
    }
    await expect(lab.getByText("Working code ↗")).toHaveAttribute(
      "href",
      /^https:\/\/github.com\/NexusFox88\//,
    );
    await lab.getByRole("button", { name: "Copy task" }).click();
    await expect(lab.locator(".lab-grid [role=status]")).toHaveText(
      /Copied|Select the text/,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
test("The merchant example reconciles each store and removes finance downloads for support", async ({
  page,
}) => {
  await page.goto("./testing-embedded-analytics/#workshop");
  const panel = page.locator(".order-ledger");
  await panel.locator("summary").press("Enter");
  await expect(panel.locator("dd b")).toHaveText("$1120");
  await page.getByRole("button", { name: "Settled only" }).click();
  await expect(panel.locator("dd b")).toHaveText("$1130");
  await panel.getByLabel("Store").selectOption("1");
  await expect(panel.locator("dd b")).toHaveText("$460");
  const link = await panel.getByRole("link").getAttribute("href");
  expect(decodeURIComponent(link)).toContain("Beta,1,460,0,5,460");
  await panel.getByLabel("Role").selectOption("support");
  await expect(panel.getByRole("link")).toHaveCount(0);
  await expect(panel.locator("dd")).toHaveCount(1);
});

test("Langfuse UTC cutoff and Clerk access checks are reachable from the guides", async ({
  page,
}) => {
  const app = "https://github.com/NexusFox88/nextjs-ai-usage-dashboard";
  await page.goto("./learn/react-token-cost/");
  await page.getByRole("link", { name: /one-token mismatch/ }).click();
  await expect(page).toHaveURL(/templates\/ai-usage\/#langfuse$/);
  const costs = page.locator("#langfuse");
  await expect(costs.getByRole("heading")).toBeInViewport();
  const diff = costs.locator("dd").last();
  await expect(diff).toHaveText("$0.000000");
  const extra = costs.getByRole("checkbox", { name: /unmatched/ });
  const midnight = costs.getByRole("checkbox", { name: /midnight/ });
  await expect(extra).toBeEnabled();
  await extra.press("Space");
  await expect(diff).toHaveText("$0.000001");
  await midnight.check();
  await expect(diff).toHaveText("−$0.399999");
  await extra.uncheck();
  await expect(diff).toHaveText("−$0.400000");
  await midnight.uncheck();
  await expect(diff).toHaveText("$0.000000");
  await expect(
    costs.getByRole("link", { name: /Run the Langfuse/ }),
  ).toHaveAttribute("href", app + "#reconcile-a-workspace-with-langfuse");
  await page.goto("./learn/tenant-safe-react-dashboard/");
  await page.getByRole("link", { name: /Test a Clerk/ }).click();
  await expect(page).toHaveURL(/templates\/customer-portal\/#clerk$/);
  const access = page.locator("#clerk");
  await expect(access.getByRole("heading")).toBeInViewport();
  await expect(access.getByRole("row", { name: /Studio North/ })).toContainText(
    "200",
  );
  await expect(access.getByRole("row", { name: /Paper Supply/ })).toContainText(
    "403",
  );
  await expect(
    access.getByRole("link", { name: /Run the Clerk/ }),
  ).toHaveAttribute("href", app + "#test-a-clerk-organization-switch");
  await expect(
    access.getByRole("link", { name: /Verify webhook/ }),
  ).toHaveAttribute(
    "href",
    app + "#remove-access-from-an-open-clerk-dashboard",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("Langfuse controls wait for the calculation while the test link stays usable", async ({
  page,
}) => {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/starters-*.js", async (route) => {
    await held;
    await route.continue();
  });
  try {
    await page.goto("./templates/ai-usage/#langfuse", {
      waitUntil: "domcontentloaded",
    });
    const costs = page.locator("#langfuse");
    const extra = costs.getByRole("checkbox", { name: /unmatched/ });
    await expect(
      costs.getByRole("link", { name: /Run the Langfuse/ }),
    ).toBeVisible();
    await expect(extra).toBeDisabled();
    await expect(
      costs.getByRole("checkbox", { name: /midnight/ }),
    ).toBeDisabled();
    release();
    await expect(extra).toBeEnabled();
    await extra.check();
    await expect(costs.locator("dd").last()).toHaveText("$0.000001");
  } finally {
    release();
  }
});
