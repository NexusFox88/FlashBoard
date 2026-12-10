import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/showcase-browser",
  timeout: 30000,
  workers: 1,
  outputDir: ".test-runtime/showcase-results",
  use: {
    baseURL: "http://127.0.0.1:4196",
    headless: true,
    trace: "off",
    video: "off",
  },
  webServer: {
    command:
      "npx vite preview --config apps/showcase/vite.config.ts --host 127.0.0.1 --port 4196 --strictPort",
    url: "http://127.0.0.1:4196",
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 } } },
  ],
});
