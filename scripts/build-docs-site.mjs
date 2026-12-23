import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname, relative } from "node:path";
const check = process.argv.includes("--check");
const stale = [];
async function emit(path, content) {
  if (!check) {
    await writeFile(path, content);
    return;
  }
  const expected = Buffer.from(content);
  const actual = await readFile(path).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!actual || !actual.equals(expected))
    stale.push(relative(resolve("."), path));
}
const root = resolve(".");
const out = resolve("docs/site");
const pages = {
  "create-embed-session": [
    "docs/embed/create-embed-session.md",
    "Create an embed session",
  ],
  "renew-embed-session": [
    "docs/embed/renew-embed-session.md",
    "Renew an iframe session",
  ],
  "revoke-embed-session": [
    "docs/embed/revoke-embed-session.md",
    "Revoke an embed session",
  ],
  "revoke-user-access": [
    "docs/embed/revoke-user-access.md",
    "Remove a customer's dashboard access",
  ],
  "row-level-security": [
    "docs/embed/row-level-security.md",
    "Enforce tenant row filters",
  ],
  "allowed-origins": [
    "docs/embed/allowed-origins.md",
    "Configure iframe and React origins",
  ],
  "query-chart": ["docs/embed/query-chart.md", "Query a saved chart"],
  "export-permissions": [
    "docs/embed/export-permissions.md",
    "Control dashboard CSV exports",
  ],
  "iframe-events": [
    "docs/embed/iframe-events.md",
    "Listen for iframe query completion",
  ],
  "deep-links": [
    "docs/embed/deep-links.md",
    "Link to a private dashboard view",
  ],

  upgrade: ["docs/UPGRADE.md", "Upgrade to 0.4.3"],
  downloads: ["docs/RELEASING.md", "Downloads and releases"],
  sql: ["docs/SQL_AUTHORING.md", "Build a SQL dataset"],
  "semantic-views": ["docs/SEMANTIC_VIEWS.md", "Define reusable metrics"],
  "date-controls": ["docs/DATE_CONTROLS.md", "Filter by date"],
  comparisons: ["docs/COMPARISON_CONTROLS.md", "Compare periods"],
  drilldown: ["docs/DRILLDOWN.md", "Explore source rows"],
  explanations: ["docs/EXPLAINING_RESULTS.md", "Explain a number"],
  "service-credentials": [
    "docs/SERVICE_CREDENTIALS.md",
    "Give your agent access",
  ],
  "asset-versions": ["docs/ASSET_AUDIT.md", "Update without overwriting"],
  metadata: ["docs/METADATA_STORAGE.md", "Metadata and recovery"],
  quickstart: ["docs/QUICKSTART.md", "Quickstart"],
  "first-dashboard": ["docs/FIRST_DASHBOARD.md", "Your first dashboard"],
  embedding: ["docs/EMBEDDING.md", "Embed with iframe"],
  "react-embedding": ["docs/reference/REACT.md", "Embed with React"],
  agents: ["skills/flashboard/SKILL.md", "Connect your agent"],
  installation: ["docs/REGISTRY_INSTALL.md", "Install the service"],
  "registry-publishing": ["docs/REGISTRY_PUBLISHING.md", "Registry publishing"],
  "data-sources": ["docs/DATA_SOURCES.md", "Choose your database"],
  connectors: ["docs/CONNECTORS.md", "Connect your data"],
  "connector-reference": [
    "docs/reference/CONNECTORS.md",
    "Database capabilities",
  ],
  dashboards: ["docs/USER_GUIDE.md", "Build and embed"],
  "cli-workflow": ["docs/CLI_WORKFLOW.md", "CLI workflow"],
  deployment: ["docs/DEPLOYMENT.md", "Deployment"],
  troubleshooting: ["docs/TROUBLESHOOTING.md", "Troubleshooting"],
  readiness: ["docs/PRODUCT_READINESS.md", "Deployment requirements"],
  cli: ["docs/reference/CLI.md", "CLI"],
  "mcp-integration": ["docs/MCP.md", "MCP integration"],
  "query-runtime": ["docs/QUERY_RUNTIME.md", "Diagnose query runs"],
  releases: ["docs/RELEASE_WORKFLOW.md", "Publish and roll back"],
  "analytics-tests": [
    "docs/ANALYTICS_TESTS.md",
    "Test a dashboard before publishing",
  ],
  "asset-history": ["docs/ASSET_HISTORY.md", "Restore an earlier definition"],
  api: ["docs/reference/API.md", "API and SDK"],
  architecture: ["docs/reference/ARCHITECTURE.md", "Architecture"],
  "skill-recovery": [
    "skills/flashboard/references/recovery.md",
    "Skill recovery",
  ],
  "skill-service": [
    "skills/flashboard/references/service.md",
    "Skill service setup",
  ],
  "skill-workflow": [
    "skills/flashboard/references/workflow.md",
    "Skill authoring workflow",
  ],
};
// Mintlify omits files outside the navigation from its sitemap and llms.txt.
const { navigation } = JSON.parse(
  await readFile(resolve(out, "docs.json"), "utf8"),
);
assert.deepEqual(
  navigation.groups.flatMap((group) => group.pages).sort(),
  ["index", ...Object.keys(pages)].sort(),
  "Include each public document exactly once in docs/site/docs.json",
);
if (!check) await mkdir(out, { recursive: true });
const routes = new Map(
  Object.entries(pages).map(([route, [file]]) => [resolve(file), route]),
);
routes.set(resolve("docs/brand/architecture.svg"), "images/architecture.svg");
routes.set(
  resolve("docs/brand/tutorial-dashboard.png"),
  "images/tutorial-dashboard.png",
);
routes.set(
  resolve("docs/brand/comparison-demo.png"),
  "images/comparison-demo.png",
);
// Keep installed Skills usable without a checkout or a documentation fetch.
const skillSources = resolve("skills/flashboard/references/data-sources.md");
routes.set(skillSources, "data-sources");
await emit(
  skillSources,
  (await readFile("docs/DATA_SOURCES.md", "utf8"))
    .replaceAll(
      "](reference/CONNECTORS.md)",
      "](https://flashboard.mintlify.app/connector-reference)",
    )
    .replaceAll(
      "](CONNECTOR_REUSE.md)",
      "](https://github.com/NexusFox88/FlashBoard/blob/main/docs/CONNECTOR_REUSE.md)",
    ),
);
for (const [route, [file, title]] of Object.entries(pages)) {
  let text = await readFile(file, "utf8");
  text = text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^# .*\n/, "");
  text = text.replace(/\]\(([^)]+)\)/g, (match, target) => {
    if (/^(?:[a-z]+:|#)/i.test(target)) return match;
    const [path, hash] = target.split("#");
    const absolute = resolve(dirname(resolve(file)), path);
    const dest = routes.get(absolute);
    return `](${dest ? "/" + dest : "https://github.com/NexusFox88/FlashBoard/blob/main/" + relative(root, absolute)}${hash ? "#" + hash : ""})`;
  });
  let fenced = false;
  text = text
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced;
        return line;
      }
      if (fenced) return line;
      return line
        .split(/(`+[^`]*`+)/g)
        .map((part, i) =>
          i % 2
            ? part
            : part
                .replace(/</g, "&lt;")
                .replace(/{/g, "&#123;")
                .replace(/}/g, "&#125;"),
        )
        .join("");
    })
    .join("\n");
  await emit(
    resolve(out, route + ".mdx"),
    `---\ntitle: ${JSON.stringify(title)}\n---\n\n${text}`,
  );
}
if (!check) await mkdir(resolve(out, "images"), { recursive: true });
for (const [source, target] of [
  ["docs/brand/logo-transparent.svg", "logo.svg"],
  ["docs/brand/architecture.svg", "architecture.svg"],
  ["docs/brand/tutorial-dashboard.png", "tutorial-dashboard.png"],
  ["docs/brand/comparison-demo.png", "comparison-demo.png"],
  ["apps/playground/public/favicon.svg", "favicon.svg"],
  ["docs/dashboard-demo.gif", "dashboard-demo.gif"],
])
  await emit(resolve(out, "images", target), await readFile(source));
if (stale.length) {
  console.error(
    "Documentation is out of sync. Run npm run docs:site and commit the generated files:\n" +
      stale.join("\n"),
  );
  process.exitCode = 1;
} else
  console.log(
    check
      ? "Documentation pages and assets are synchronized."
      : `Generated ${Object.keys(pages).length} documentation pages.`,
  );
