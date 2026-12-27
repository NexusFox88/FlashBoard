import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { templates } from "./src/recipes";

export async function buildStarters(out: string) {
  const dir = await mkdtemp(resolve(tmpdir(), "dashboard-"));
  try {
    const source = "examples/starters/";
    for (const file of [
      "README.md",
      "package-lock.json",
      "package.json",
      "tsconfig.json",
      "index.html",
      "data.ts",

      "report.css",
    ])
      await copyFile(source + file, resolve(dir, file));
    await copyFile("LICENSE", resolve(dir, "LICENSE"));
    await writeFile(
      resolve(dir, "meter.ts"),
      'export { meter } from "./components/meter";\n',
    );
    const report = await readFile(source + "report.tsx", "utf8");
    await mkdir(resolve(dir, "components"));
    for (const name of [
      "fb-total.ts",
      "fb-panel.tsx",
      "meter.ts",
      "sales-analytics.tsx",
      "drilldown-drawer.tsx",
      "csv-export.tsx",
      "usage-analytics.tsx",
      ...Array.from(
        report.matchAll(/from "\.\.\/components\/([a-z-]+)"/g),
        (m) => m[1] + ".tsx",
      ),
    ])
      await copyFile(
        "examples/components/" + name,
        resolve(dir, "components", name),
      );
    await writeFile(
      resolve(dir, "report.tsx"),
      report.replaceAll("../components/", "./components/"),
    );
    const entry = await readFile(source + "main.tsx", "utf8");
    for (const id of Object.keys(templates)) {
      await writeFile(
        resolve(dir, "main.tsx"),
        entry.replace('"saas-revenue"', JSON.stringify(id)),
      );
      execFileSync(
        "tar",
        [
          "-czf",
          resolve(out, "templates", id, "project.tar.gz"),
          "-C",
          dir,
          ".",
        ],
        { env: { ...process.env, COPYFILE_DISABLE: "1" } },
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
