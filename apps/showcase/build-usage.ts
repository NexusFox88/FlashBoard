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
import { usageArchive, usageVersion, usageExample } from "./src/usage-install";
import { site, repo } from "./src/content";

// Reuse the same component and types as the source registry and interactive demo.
export async function buildUsage(out: string) {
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
          version: usageVersion,
          private: true,
          license: "MIT",
          type: "module",
          description:
            "React dashboard for AI requests, tokens and estimated model costs.",
          repository: repo,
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
        "npm install " + site + usageArchive,
        "```",
        "",
        "```tsx",
        usageExample,
        "```",
        "",
        "Expect one billable request, 350,000 tokens and $1 at the sample rates. Send only authorized, finalized events in day order. Each ID identifies one billable operation across the result. Identical retries count once. Resolve conflicting revisions before rendering. Use a distinct model label per rate and reserve All for the filter. Rates are USD per million tokens. Estimates exclude cache and tool charges.",
        "",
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
