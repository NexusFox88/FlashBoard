import { createServer } from "node:http";
import { handle } from "./handler.mjs";
// Local Vite companion only. Mount handle() on your backend in production.
const api = createServer(async (req, res) => {
  try {
    if (req.method !== "POST" || req.url.split("?")[0] !== "/api/flashboard") {
      res.writeHead(404).end();
      return;
    }
    const reply = await handle(
      new Request(process.env.APP_ORIGIN + req.url, {
        method: "POST",
        headers: req.headers,
      }),
    );
    res
      .writeHead(reply.status, Object.fromEntries(reply.headers))
      .end(await reply.text());
  } catch {
    res.writeHead(503).end();
  }
});
api.listen(0, "127.0.0.1", async () => {
  const { preview } = await import("vite");
  try {
    const origin = new URL(process.env.APP_ORIGIN);
    const running = await preview({
      configFile: false,
      preview: {
        host: "127.0.0.1",
        port: Number(origin.port),
        strictPort: true,
        proxy: { "/api/flashboard": "http://127.0.0.1:" + api.address().port },
      },
    });
    running.printUrls();
  } catch {
    api.close();
    process.exitCode = 1;
  }
});
