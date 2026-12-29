import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export async function buildRelay(out: string) {
  const cwd = "examples/relay";
  const dest = resolve(out, "relay");
  execFileSync(process.execPath, ["build.mjs"], { cwd, stdio: "inherit" });
  await copyFile(cwd + "/dist/index.html", resolve(dest, "index.html"));
  const file = resolve(dest, "relay.tar.gz");
  // Allowlist every downloadable file. Never ship local sign-in data or builds.
  execFileSync(
    "tar",
    [
      "-czf",
      file,
      ".gitignore",
      "LICENSE",
      "README.md",
      "README.zh-CN.md",
      "package.json",
      "package-lock.json",
      "compose.yaml",
      "app.jsx",
      "build.mjs",
      "check-browser.mjs",
      "check-live.mjs",
      "gateway.mjs",
      "gateway.test.mjs",
      "local.mjs",
      "relay.css",
      "report.jsx",
      "server.mjs",
      "start.mjs",
      "store.mjs",
    ],
    { cwd, env: { ...process.env, COPYFILE_DISABLE: "1" } },
  );
  const hash = createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
  await writeFile(file + ".sha256", hash + "  relay.tar.gz\n");
}
