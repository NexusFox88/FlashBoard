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
export async function buildRegistry(out: string) {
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
      const content = (await readFile(source, "utf8")).replace(
        '"../task-analytics/task-summary"',
        '"./task-summary"',
      );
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
