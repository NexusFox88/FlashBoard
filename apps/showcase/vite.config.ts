import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  resolve: { dedupe: ["react", "react-dom", "echarts"] },
  server: { host: "127.0.0.1", port: 4196, strictPort: true },
  build: { outDir: "dist", emptyOutDir: true },
});
