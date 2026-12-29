import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import {
  npmUsageVersion,
  usageArchive,
  usageVersion,
  usageExample,
} from "./src/usage-install";
import { site, repo } from "./src/content";

// Reuse the same component and types as the source registry and interactive demo.
export async function buildUsage(out: string, registry = false) {
  const dir = await mkdtemp(join(tmpdir(), "ai-usage-"));
  try {
    const entry = "examples/components/ai-usage-dashboard.tsx";
    await build({
      entryPoints: [entry],
      bundle: true,
      format: "esm",
      target: "es2022",
      jsx: "automatic",
      external: ["react"],
      outfile: join(dir, "index.js"),
      minify: true,
      legalComments: "inline",
    });
    execFileSync(
      process.execPath,
      [
        "node_modules/typescript/bin/tsc",
        entry,
        "--declaration",
        "--emitDeclarationOnly",
        "--outDir",
        dir,
        "--strict",
        "--skipLibCheck",
        "--module",
        "ESNext",
        "--moduleResolution",
        "bundler",
        "--target",
        "ES2022",
        "--jsx",
        "react-jsx",
      ],
      { stdio: "inherit" },
    );
    await copyFile("examples/starters/report.css", join(dir, "styles.css"));
    await copyFile("LICENSE", join(dir, "LICENSE"));
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify(
        {
          name: "@flash_board/ai-usage",
          version: registry ? npmUsageVersion : usageVersion,
          ...(registry
            ? {
                keywords: [
                  "react",
                  "dashboard",
                  "llm",
                  "ai-sdk",
                  "token-usage",
                  "cost-tracking",
                  "embedded-analytics",
                ],
              }
            : { private: true }),
          license: "MIT",
          type: "module",
          description:
            "React dashboard for AI requests, tokens and estimated model costs.",
          repository: registry
            ? { type: "git", url: "git+" + repo + ".git" }
            : repo,
          homepage: site + "templates/ai-usage/",
          files: [
            "index.js",
            "ai-usage-dashboard.d.ts",
            "meter.d.ts",
            "styles.css",
          ],
          main: "./index.js",
          types: "./ai-usage-dashboard.d.ts",
          exports: {
            ".": { types: "./ai-usage-dashboard.d.ts", default: "./index.js" },
            "./styles.css": "./styles.css",
          },
          sideEffects: ["./styles.css"],
          peerDependencies: { react: "^18.2.0 || ^19.0.0" },
        },
        null,
        2,
      ),
    );
    await writeFile(
      join(dir, "README.md"),
      [
        "# AI usage dashboard for React",
        "",
        "Install in an existing React app with npm and import the stylesheet once.",
        "",
        "```sh",
        "npm install " +
          (registry ? "@flash_board/ai-usage" : site + usageArchive),
        "```",
        "",
        "```tsx",
        usageExample,
        "```",
        "",
        "Expect one billable request, 350,000 tokens and $1 at the sample rates. Send only authorized, finalized events in day order. Each ID identifies one billable operation across the result. Identical retries count once. Resolve conflicting revisions before rendering. Use a distinct model label per rate and reserve All for the filter. Rates are USD per million tokens. Estimates exclude cache and tool charges.",
        "",
        ...(registry
          ? [
              "React 18.2+ or 19. ESM with TypeScript declarations. In Next.js put the report in a client component. No server, API key or telemetry. Scope rows on your backend before sending them to React.",
              "",
              "[Relay · AI SDK and PostgreSQL reference app](https://github.com/NexusFox88/FlashBoard/tree/main/examples/relay)",
              "",
              "中文 · 在服务端检查工作区权限后，传入按日期排序的请求。相同 ID 的重复投递只计一次。价格单位为美元 / 百万 token，估算不含缓存和工具调用。",
              "",
            ]
          : []),
        "[Example and source](" + site + "templates/ai-usage/)",
        "",
      ].join("\n"),
    );
    const [pack] = JSON.parse(
      execFileSync("npm", ["pack", "--ignore-scripts", "--json"], {
        cwd: dir,
        encoding: "utf8",
      }),
    );
    const data = await readFile(join(dir, pack.filename));
    const hash = createHash("sha256").update(data).digest("hex");
    if (registry) {
      await mkdir(out, { recursive: true });
      await writeFile(resolve(out, pack.filename), data);
      console.log(
        pack.filename,
        hash,
        pack.files.map((f: { path: string }) => f.path),
      );
      return;
    }
    const dest = resolve(out, usageArchive);
    await mkdir(resolve(out, "r"), { recursive: true });
    await writeFile(dest, data);
    await writeFile(
      dest + ".sha256",
      hash + "  " + usageArchive.split("/").pop() + "\n",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
