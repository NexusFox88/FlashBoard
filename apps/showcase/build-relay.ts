import { files } from "../../scripts/relay/files.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { site } from "./src/content";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export async function buildRelay(out: string) {
  const cwd = "examples/relay";
  const dest = resolve(out, "relay");
  execFileSync(process.execPath, ["build.mjs"], { cwd, stdio: "inherit" });
  const html = await readFile(cwd + "/dist/index.html", "utf8");
  await writeFile(
    resolve(dest, "index.html"),
    html
      .replace(
        "</head>",
        `<link rel="canonical" href="${site}relay/"><meta property="og:image" content="${site}relay/share.jpg"></head>`,
      )
      .replace(
        '<div id="app"></div>',
        `<div id="app"><main><h1>Relay · AI usage dashboard for React</h1><p>Explore synthetic token usage by model and workspace. Simulate a request, then replay its delivery. Only the first event adds to the cost.</p><a href="../built-with-flashboard/">Track Vercel AI SDK usage with PostgreSQL</a></main></div>`,
      ),
  );
  const file = resolve(dest, "relay.tar.gz");
  // Allowlist every downloadable file. Never ship local sign-in data or builds.
  execFileSync("tar", ["-czf", file, ...files], {
    cwd,
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
  const hash = createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
  await writeFile(file + ".sha256", hash + "  relay.tar.gz\n");
}
