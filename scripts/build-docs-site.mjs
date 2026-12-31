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
const descriptions = {
  components:
    "Render authorized rows or run tenant-scoped queries in your Node.js application with the SDK. Reuse your database connection and existing login.",
  "analytics-catalog":
    "Build an authorized field picker. Read the current viewer’s metrics, dimensions and filters before running a dashboard query.",
  "viewer-http":
    "Run the same dashboard session in curl, Node.js and Python. Issue a grant, query PostgreSQL, revoke it and confirm the old token returns 403.",
  "agent-embedding":
    "Give a coding agent a registered data source and scoped author access. Verify that only the application can issue viewer grants.",
  "query-analytics":
    "Call the FlashBoard JavaScript SDK once and render the same revenue rows with ECharts, Recharts and a React table. Verify the aggregate count in PostgreSQL.",
  "cli-workflow":
    "Connect a read-only data source, check a dashboard and embed it with the FlashBoard CLI from a terminal or coding agent.",
  "registry-publishing":
    "Release maintainers can check package ownership, registry versions and published artifacts before announcing a release.",
  "skill-recovery":
    "Recover an interrupted agent workflow by checking existing connections, dataset IDs and saved dashboards before retrying.",
  "skill-workflow":
    "Guide a coding agent from a registered database to a tested, interactive dashboard inside your application.",
  "skill-service":
    "Set up the service and private configuration your coding agent needs to work with FlashBoard.",
  api: "Find the FlashBoard SDK methods and HTTP endpoints for viewer access, dashboard queries and embedding.",
  "first-dashboard":
    "Run a five-order example locally, filter the dashboard and check the exported rows against a known revenue total.",
  quickstart:
    "Connect your own database and give Codex or Claude Code a verifiable dashboard task. Keep the login in your app.",
  "react-embedding":
    "Embed a React chart without an iframe, pass authorized rows to ResultChart or load a saved dashboard. Run the Next.js and PostgreSQL example.",
  sql: "Use reviewed SQL for a reusable dataset and test the result before granting access to a customer dashboard.",
  "mcp-integration":
    "Configure the FlashBoard MCP server and check which authoring tools your coding agent can call.",
  "analytics-tests":
    "Check a dashboard against known numbers and prove tenant isolation before applying a change.",
  cli: "Look up FlashBoard commands and JSON inputs for connections, dashboards, queries and releases.",
  dashboards:
    "Choose fields and chart types, check a query and publish a dashboard that uses your application login.",
  "date-controls":
    "Set the date range, time grain and presets available to a viewer in an embedded dashboard.",
  downloads:
    "Find the published npm packages, container images and downloadable files for installing FlashBoard.",
  explanations:
    "Trace a result back to the metric definition and filters that produced it without exposing raw credentials.",
  metadata:
    "Choose metadata storage, understand the writer lock and plan backup and restore for a self-hosted service.",
  readiness:
    "Check deployment requirements and limits before serving customer dashboards with FlashBoard.",
  "service-credentials":
    "Limit an agent to specific operations and data connections. Issue a separate credential for the backend and revoke unused credentials.",
  upgrade:
    "Upgrade an existing deployment and check metadata compatibility before switching client versions.",
  "create-embed-session":
    "Issue a short-lived viewer grant from a verified login. Bind the dashboard to an allowed origin and tenant policy.",
  "revoke-user-access":
    "End dashboard access when a customer leaves a team. Revoke active viewer grants and prevent reissue.",
  "allowed-origins":
    "Choose the correct browser origin for an iframe or a React chart and diagnose cross-origin errors.",
  "deep-links":
    "Restore approved filters and a private dashboard view when a customer follows a link back to your application.",
  "iframe-events":
    "Listen for iframe state and chart completion events and verify the sending window and origin.",
  "renew-embed-session":
    "Refresh a viewer session before it expires and preserve allowed dashboard state after rechecking the current login.",
};
const pages = {
  components: ["docs/COMPONENTS.md", "React components and shadcn"],
  "analytics-catalog": ["docs/embed/analytics-catalog.md", "analyticsCatalog"],
  "viewer-http": ["docs/embed/viewer-http.md", "Viewer HTTP API"],
  "agent-embedding": ["docs/AGENT_EMBEDDING.md", "Embed with a coding agent"],
  "query-analytics": [
    "docs/QUERY_ANALYTICS.md",
    "queryAnalytics with ECharts and React",
  ],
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

  upgrade: ["docs/UPGRADE.md", "Upgrade to 0.8.1"],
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
  "react-embedding": [
    "docs/reference/REACT.md",
    "React SDK for embedded analytics",
  ],
  agents: ["docs/agents/connect.md", "Connect your agent"],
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
  "skill-recovery": ["docs/agents/recovery.md", "Skill recovery"],
  "skill-service": ["docs/agents/service.md", "Skill service setup"],
  "skill-workflow": ["docs/agents/workflow.md", "Skill authoring workflow"],
};
// Mintlify omits files outside the navigation from its sitemap and llms.txt.
const { navigation, seo } = JSON.parse(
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
// A single route table drives the hosted Markdown and the source fallback.
// Keep the fallback on github.com so it survives a docs host outage.
const canonical = seo.metatags.canonical;
// The platform resolves relative card targets against its own alias when
// converting MDX for clients that request Markdown.
const landing = await readFile(resolve(out, "index.mdx"), "utf8");
assert.doesNotMatch(
  landing,
  /(?:href=["']|\]\()\/(?!images\/)/,
  "Use canonical documentation URLs in the hand-written landing page",
);
assert(
  landing.includes(canonical + "/quickstart"),
  "Keep the install card on the canonical host",
);
const repository = "https://github.com/NexusFox88/FlashBoard";
const sources = {
  index: ["docs/site/index.mdx", "Open-source embedded BI for coding agents"],
  ...pages,
};
const introduction = [
  "# FlashBoard embedded analytics",
  "",
  "> Self-hosted embedded BI for coding agents. Build dashboards via MCP and enforce tenant row filters with your existing login.",
  "",
  "[NexusFox88/FlashBoard](" +
    repository +
    ") · [Website](https://nexusfox88.github.io/FlashBoard/) · [Documentation](" +
    canonical +
    "/)",
  "",
];
const listing = [...introduction];
const fallback = [...introduction];
for (const { group, pages: slugs } of navigation.groups) {
  listing.push("## " + group, "");
  fallback.push("## " + group, "");
  for (const slug of slugs) {
    const [path, name] = sources[slug];
    await readFile(path);
    const web = canonical + "/" + (slug === "index" ? "" : slug);
    const source = repository + "/blob/main/" + path;
    const summary = descriptions[slug] ? " — " + descriptions[slug] : "";
    listing.push(
      "- [" +
        name +
        "](" +
        web +
        ")" +
        summary +
        " · [Markdown](" +
        canonical +
        "/" +
        slug +
        ".md) · [GitHub](" +
        source +
        ")",
    );
    fallback.push(
      "- [" +
        name +
        "](" +
        relative("docs", path) +
        ") · [Hosted guide](" +
        web +
        ")",
    );
  }
  listing.push("");
  fallback.push("");
}
await emit(resolve(out, "llms.txt"), listing.join("\n"));
await emit(resolve("docs/README.md"), fallback.join("\n"));

for (const [route, [file, title]] of Object.entries(pages)) {
  let text = await readFile(file, "utf8");
  text = text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^# .*\n/, "");
  text = text.replace(/\]\(([^)]+)\)/g, (match, target) => {
    if (/^(?:[a-z]+:|#)/i.test(target)) return match;
    const [path, hash] = target.split("#");
    const absolute = resolve(dirname(resolve(file)), path);
    const dest = routes.get(absolute);
    return `](${dest ? (dest.startsWith("images/") ? "" : canonical) + "/" + dest : "https://github.com/NexusFox88/FlashBoard/blob/main/" + relative(root, absolute)}${hash ? "#" + hash : ""})`;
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
  if (route === "downloads") {
    text = text.replace(
      /^(## Previous release[^\n]*)\n([\s\S]*?)(?=^## )/gm,
      (_, title, body) =>
        `${title}\n\n<Accordion title="Show release details">\n\n${body.trim()}\n\n</Accordion>\n\n`,
    );
  }
  await emit(
    resolve(out, route + ".mdx"),
    `---\ntitle: ${JSON.stringify(title)}\n${descriptions[route] ? "description: " + JSON.stringify(descriptions[route]) + "\n" : ""}---\n\n${text}\n\n[View source on GitHub](${repository}/blob/main/${file})\n`,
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
