import { deepStrictEqual } from "node:assert";
import { access } from "node:fs/promises";
import { templates } from "./src/recipes";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, basename } from "node:path";
import { catalog, dependencies, usage, type Id } from "./src/registry";
import { site } from "./src/content";

function paths(id: Id) {
  if (id === "result-switch")
    return ["result-view", "result-switch"].map(
      (name) => "examples/next-postgres/app/" + name + ".tsx",
    );
  const tasks = "examples/task-analytics/task-summary.ts";
  if (id === "task-analytics")
    return [tasks, "examples/task-analytics/task-analytics.tsx"];
  return [
    "examples/components/fb-panel.tsx",
    ...(["sales-analytics", "usage-analytics", "saas-overview"].includes(id)
      ? ["examples/components/fb-total.ts"]
      : []),
    ...(id === "customer-activity" ? [tasks] : []),
    "examples/components/" + id + ".tsx",
  ];
}

export function githubRegistry() {
  const items = catalog.map(([name, title, group, description]) => ({
    name,
    title,
    description,
    type: group === "Reports" ? "registry:block" : "registry:component",
    dependencies: dependencies(name),
    files: paths(name).map((path) => ({ type: "registry:component", path })),
  }));
  const dashboards = [
    ["ai-usage", "ai-usage-dashboard", ["usage-analytics", "breakdown"]],
    [
      "customer-portal",
      "multi-tenant-dashboard",
      ["sales-analytics", "breakdown", "drilldown-drawer", "csv-export"],
    ],
  ] as const;
  const blocks = dashboards.map(([id, name, components]) => {
    const [title, description] = templates[id];
    const sources = new Set([
      ...components.flatMap((id) => paths(id)),
      "examples/components/dashboard-parts.tsx",
      "examples/starters/report.css",
      ...(id === "ai-usage" ? ["examples/components/meter.ts"] : []),
      "examples/components/" + name + ".tsx",
    ]);
    return {
      name,
      title,
      description,
      type: "registry:block",
      files: [...sources].map((path) => ({ type: "registry:component", path })),
    };
  });
  return {
    $schema: "https://ui.shadcn.com/schema/registry.json",
    name: "flashboard",
    homepage: site,
    items: [...items, ...blocks],
  };
}
export async function buildRegistry(out: string) {
  const manifest = githubRegistry();
  deepStrictEqual(
    JSON.parse(await readFile("registry.json", "utf8")),
    manifest,
    "Regenerate the GitHub registry with npm run registry:build",
  );
  for (const item of manifest.items)
    for (const file of item.files) await access(file.path);
  const dir = resolve(out, "r");
  await mkdir(dir, { recursive: true });
  const checksums: Record<string, string> = {};
  async function save(path: string, content: string) {
    checksums[path] = createHash("sha256").update(content).digest("hex");
    await writeFile(resolve(dir, path), content);
  }
  const items = [];
  for (const entry of catalog) {
    const [name, title, group, description] = entry;
    await mkdir(resolve(dir, name), { recursive: true });
    const files = [];
    for (const source of paths(name)) {
      const file = basename(source);
      const content = await readFile(source, "utf8");
      await save(name + "/" + file, content);
      files.push({
        type: "registry:component",
        path: "components/" + file,
        content,
      });
    }
    const item = {
      name,
      type: group === "Reports" ? "registry:block" : "registry:component",
      title,
      description,
      dependencies: dependencies(name),
      files,
    };
    await save(name + "/example.tsx", usage(entry));
    await save(
      name + ".json",
      JSON.stringify(
        { $schema: "https://ui.shadcn.com/schema/registry-item.json", ...item },
        null,
        2,
      ) + "\n",
    );
    items.push({
      ...item,
      files: files.map(({ type, path }) => ({ type, path })),
    });
  }
  const index =
    JSON.stringify(
      {
        $schema: "https://ui.shadcn.com/schema/registry.json",
        name: "flashboard",
        homepage: site,
        items,
      },
      null,
      2,
    ) + "\n";
  await writeFile(resolve(out, "registry.json"), index);
  await save("registry.json", index);
  await save(
    "viewer-report.tsx",
    await readFile("examples/components/viewer-report.tsx", "utf8"),
  );
  await save("LICENSE", await readFile("LICENSE", "utf8"));
  await writeFile(
    resolve(dir, "checksums.json"),
    JSON.stringify(checksums, null, 2) + "\n",
  );
  return items;
}
