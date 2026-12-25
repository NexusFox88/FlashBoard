import { defineConfig } from "@playwright/test";
import showcase from "./playwright.showcase.config.mjs";

// Run the same assertions against the published project subpath without
// starting the local preview server. Allow time for uncached video downloads.
export default defineConfig({
  ...showcase,
  webServer: undefined,
  outputDir: ".test-runtime/public-showcase-results",
  timeout: 60000,
  expect: { timeout: 15000 },
  use: { ...showcase.use, baseURL: "https://nexusfox88.github.io/FlashBoard/" },
});
