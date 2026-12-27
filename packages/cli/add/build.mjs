import { build } from "vite";
await build({
  configFile: false,
  publicDir: false,
  build: { emptyOutDir: false, rollupOptions: { input: "analytics.html" } },
});
