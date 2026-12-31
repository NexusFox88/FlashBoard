import { readFile, readdir, stat } from "node:fs/promises";
import { resolve, dirname, relative, extname } from "node:path";
import {
  semanticViewInputSchema,
  datasetInputSchema,
  querySchema,
  dashboardInputSchema,
  embedInputSchema,
} from "@flash_board/schema";

const root = resolve(".");
const documents = [];
async function collect(path) {
  const info = await stat(path);
  if (info.isDirectory()) {
    for (const entry of await readdir(path))
      await collect(resolve(path, entry));
  } else if (extname(path) === ".md") documents.push(path);
}
for (const path of [
  "README.md",
  "CONTRIBUTING.md",
  "CHANGELOG.md",
  "packages/react/README.md",
  "packages/client/README.md",
  "packages/cli/README.md",
  "packages/schema/README.md",
  "SECURITY.md",
  ".github/ISSUE_TEMPLATE",
  ".github/pull_request_template.md",
  "docs",
  "skills",
  "examples/workflow",
  "examples/embedded-orders/README.md",
  "examples/next-postgres/README.md",
  "examples/supabase/README.md",
  "examples/analytics/README.md",
  "examples/bookmarks",
  "examples/order-link",
  "packages/cli/templates",
  "packages/cli/deployment",
])
  await collect(resolve(root, path));
const failures = [];
// The Mintlify landing page is hand-written, outside the generated page set.
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const { registryVersion: cliVersion } = JSON.parse(
  await readFile("packages/cli/package.json", "utf8"),
);
const repository = "https://github.com/NexusFox88/FlashBoard";
for (const file of [
  "README.md",
  "docs/site/index.mdx",
  "skills/flashboard/SKILL.md",
]) {
  const content = await readFile(file, "utf8");
  const pins = [
    ...content.matchAll(
      /@flash_board\/cli@(\d+\.\d+\.\d+)|FlashBoard\/releases\/tag\/v(\d+\.\d+\.\d+)/g,
    ),
  ];
  if (
    !pins.some(([, cli]) => cli === cliVersion) ||
    (file !== "skills/flashboard/SKILL.md" &&
      !content.includes(`](${repository}/releases/tag/v${version})`)) ||
    pins.some(([, cli, release]) =>
      cli ? cli !== cliVersion : release !== version,
    )
  )
    failures.push(
      `${file}: expected CLI ${cliVersion} and release links for ${version}`,
    );
}
// Source and installation receipts must track the same release, even before
// the final commit and workflow URLs are known. Historical sections stay pinned.
const installation = (await readFile("docs/REGISTRY_INSTALL.md", "utf8"))
  .split("### Public installation checks")[1]
  ?.split("\n### ")[0];
for (const href of [
  repository + "/tree/v" + version,
  repository + "/releases/download/v" + version + "/release-evidence.json",
]) {
  if (!installation?.includes("(" + href + ")"))
    failures.push("Installation guide missing current release link " + href);
}
// Product copy and drafts have different lifecycles. Keep genuine draft previews intact.
for (const file of [...documents, "docs/site/index.mdx"]) {
  if (/\bdeveloper[ -]+preview\b/i.test(await readFile(file, "utf8")))
    failures.push(
      relative(root, file) +
        ": use versioned release and deployment information",
    );
}
const headingCache = new Map();
async function headings(path) {
  if (headingCache.has(path)) return headingCache.get(path);
  const content = await readFile(path, "utf8");
  const found = new Set();
  const counts = new Map();
  let fenced = false;
  for (const line of content.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (!heading) continue;
    const base = heading[1]
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_ -]/gu, "")
      .replace(/ /g, "-");
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    found.add(count ? `${base}-${count}` : base);
  }
  headingCache.set(path, found);
  return found;
}
let checked = 0;
for (const path of documents) {
  const content = await readFile(path, "utf8");
  // Repository docs use inline links; remote links are intentionally not fetched.
  for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1].replace(/^<|>$/g, "");
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const [file, anchor] = target.split("#");
    const destination = file
      ? resolve(dirname(path), decodeURIComponent(file))
      : path;
    if (relative(root, destination).startsWith("..")) {
      failures.push(`${relative(root, path)}: link escapes repository`);
      continue;
    }
    try {
      await stat(destination);
      if (
        anchor &&
        extname(destination) === ".md" &&
        !(await headings(destination)).has(decodeURIComponent(anchor))
      )
        failures.push(`${relative(root, path)}: missing anchor ${target}`);
      checked++;
    } catch {
      failures.push(`${relative(root, path)}: missing link ${target}`);
    }
  }
}
for (const [file, schema] of Object.entries({
  dataset: datasetInputSchema,
  query: querySchema,
  dashboard: dashboardInputSchema,
  policy: embedInputSchema,
})) {
  const parsed = schema.safeParse(
    JSON.parse(
      await readFile(resolve(root, `examples/workflow/${file}.json`), "utf8"),
    ),
  );
  if (!parsed.success)
    failures.push(`examples/workflow/${file}.json: invalid public input shape`);
}
if (
  !semanticViewInputSchema.safeParse(
    JSON.parse(
      await readFile(resolve(root, "examples/semantic-revenue.json"), "utf8"),
    ),
  ).success
)
  failures.push("examples/semantic-revenue.json: invalid semantic definition");
for (const file of ["docs/DIMENSION_FILTERS.md", "docs/DRILLDOWN.md"]) {
  try {
    const source = await readFile(file, "utf8");
    const example = source.match(/```json\n([\s\S]*?)\n```/)?.[1];
    dashboardInputSchema.parse(JSON.parse(example ?? ""));
  } catch {
    failures.push(`${file}: invalid dashboard example`);
  }
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else
  console.log(
    JSON.stringify({
      documents: documents.length,
      localLinks: checked,
      examples: 7,
      remoteLinksChecked: false,
    }),
  );
