import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/*.spec.mjs",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45000,
  expect: { timeout: 10000 },
  reporter: "list",
  outputDir: ".test-runtime/browser-results",
  use: {
    browserName: "chromium",
    headless: true,
    locale: "en-US",
    timezoneId: "UTC",
    acceptDownloads: true,
    // Session bearer tokens occur in requests: do not retain network traces or video.
    trace: "off",
    video: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium-desktop",
      use: { viewport: { width: 1280, height: 900 } },
    },
    { name: "chromium-narrow", use: { viewport: { width: 390, height: 844 } } },
  ],
});
