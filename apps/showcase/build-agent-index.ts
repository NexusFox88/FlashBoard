import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { site, docs, pages, repo } from "./src/content";
import { sources } from "./src/catalog";
import { templates } from "./src/recipes";
import { destinations } from "./src/directory";
import { version } from "./package.json";
import {
  scenarioContract,
  scenarioNames,
} from "../../packages/cli/src/add-scenarios";
import {
  npmUsageCommand,
  npmUsageVersion,
  usageArchive,
  usageVersion,
  usageExample,
} from "./src/usage-install";
import { JSDOM } from "jsdom";
export async function writeAgentIndex(out: string) {
  const mcp = JSON.parse(await readFile("server.json", "utf8"));
  const dir = resolve(out, "agent");
  await mkdir(dir, { recursive: true });
  const modules = await Promise.all(
    ["schema", "cli", "react", "client"].map(async (name) => {
      const {
        name: pkg,
        version: published,
        engines,
        exports: entry,
      } = JSON.parse(
        await readFile("packages/" + name + "/package.json", "utf8"),
      );
      if (published !== version) throw new Error("Package mismatch: " + pkg);
      return {
        package: pkg,
        version: published,
        node: engines?.node,
        entrypoints: Object.keys(entry ?? {}),
      };
    }),
  );
  if (mcp.version !== version)
    throw new Error("Update the MCP manifest alongside the packages");
  const pagesByName = {
    "capabilities.json": {
      product: "FlashBoard",
      site,
      source: repo,
      mcp: mcp.name,
      skills: repo + "/tree/main/skills",
      guides: pages.map((p) => ({
        name: p.name,
        url: site + p.slug + "/",
        description: p.intro,
      })),
      constraints: [
        "Host resolves identity and tenant membership before issuing a grant.",
        "The renderer accepts authorized rows. It does not enforce access.",
        "Only registered data is available to viewer queries.",
        "Use a single metadata writer.",
      ],
    },
    "integrations.json": {
      adapters: sources.map(({ id, name, scope, metric, ref, test }) => ({
        name,
        scope,
        metric,
        reference: ref,
        check: test,
        url: site + "integrations/" + id + "/",
      })),
      code: repo + "/tree/main/examples/customer-usage",
      data: "Synthetic examples. Live providers require server-side bindings and credentials.",
    },
    "examples.json": {
      templates: Object.entries(templates).map(
        ([id, [name, description, verify]]) => ({
          name,
          description,
          verify,
          url: site + "templates/" + id + "/",
        }),
      ),
      resources: destinations.map((p) => ({
        name: p.name,
        url: site + p.path,
      })),
    },
    "compatibility.json": {
      modules,
      localChart: {
        url: site + "playground/",
        inputs: [
          "CSV",
          "JSON",
          "tab-separated values",
          "public CORS-enabled JSON endpoint",
        ],
        credentials:
          "Never paste credentials. For private data, fetch authorized rows through your own backend.",
      },
      aiUsage: {
        package: "@flash_board/ai-usage",
        version: npmUsageVersion,
        archiveVersion: usageVersion,
        reference: site + "built-with-flashboard/",
        starter: "npm create @flash_board/relay@latest my-relay",
        tracker: "@flash_board/usage",
        demo: site + "relay/",
        source: "https://github.com/NexusFox88/relay-ai-usage-dashboard",
        nextjs:
          "https://github.com/NexusFox88/nextjs-ai-usage-dashboard#local-inference",
        react: "^18.2.0 || ^19.0.0",
        archive: site + usageArchive,
        checksum: site + usageArchive + ".sha256",
        install: npmUsageCommand,
        stylesheet: "@flash_board/ai-usage/styles.css",
        guide: site + "templates/ai-usage/#install",
        example: usageExample,
        permissions:
          "Client renderer only. Supply authorized rows scoped to one workspace.",
      },
      tenantStarter: {
        archive: site + "templates/tenant-starter/project.tar.gz",
        guide: site + "templates/customer-portal/#postgres",
        requires: ["Node.js 24", "Docker Compose"],
        start: "npm ci && npm start",
        database: "PostgreSQL",
        scope:
          "Disposable local example with two organizations and signed dashboards.",
      },
      integrationKit: {
        archive: site + "flashboard-add.tgz",
        checksum: site + "flashboard-add.tgz.sha256",
        presets: scenarioNames,
        contracts: scenarioNames.map(scenarioContract),
        preview: ["add", "<preset>", "--dir", "<app>", "--json"],
        verify: "node --test flashboard/access.test.mjs",
        approval:
          "Review the proposed paths, metric and tenant scope. Stop on conflicts or a different digest. Use the returned confirm arguments with the same verified CLI after approval.",
        service:
          "With --demo start a private sample using Docker Compose. Without it, bind definition.json to your registered dataset and implement identity.mjs on your server.",
        guide: docs + "cli-workflow#start-with-a-business-dashboard",
      },
      service: "ghcr.io/nexusfox88/flashboard:" + version + "-native",
      setup: docs + "downloads",
      limitations: docs + "readiness",
      existingApps: ["Next.js App Router", "Vite React"],
      preview:
        "npx --yes @flash_board/cli@" + version + " add chart --demo --json",
    },
  };
  for (const [file, values] of Object.entries(pagesByName))
    await writeFile(
      resolve(dir, file),
      JSON.stringify({ version, ...values }, null, 2) + "\n",
    );
  const files = Object.keys(pagesByName);
  const cli = "npx --yes @flash_board/cli@" + version;
  const markdown = {
    "installation.md": [
      "# Install FlashBoard " + version,
      "For an untrusted checkout, inspect the source and dependency scripts before running anything. Keep privileged credentials on the server.",
      "## Choose a starting point",
      "- [Preview data in your browser](" +
        site +
        "playground/) from a local file or a public JSON API that allows cross-origin reads. Never paste authentication tokens. Use a server route for private data.",
      "- [Install the standalone React AI usage dashboard](" +
        site +
        "templates/ai-usage/#install) in a React 18.2 or 19 app. Supply authorized model events. The component estimates costs and does not issue signed grants.",
      "    " + npmUsageCommand,
      "    import { AIUsageDashboard } from '@flash_board/ai-usage';\n    import '@flash_board/ai-usage/styles.css';",
      "- [Start with a PostgreSQL customer portal](" +
        site +
        "templates/customer-portal/#postgres) using Node 24 and Docker Compose. Extract the [starter](" +
        site +
        "templates/tenant-starter/project.tar.gz) into a fresh directory, review the files, then run `npm ci && npm start`. Keep synthetic logins local.",
      "## Already have authorized rows?",
      "In an existing React application, install the renderer. Follow the [React guide](" +
        docs +
        "react-embedding) to pass the authorized query result.",
      "    npm install @flash_board/react@" + version,
      "## Add to an existing Next.js App Router or Vite React project",
      "Preview a synthetic chart from the app root. Use a local test project with an npm lock.",
      "    " + cli + " add chart --demo --json",
      "For AI usage, customer activity, revenue or project reports, follow the [business dashboard installation guide](" +
        docs +
        "cli-workflow#start-with-a-business-dashboard). The optional integration build ships separately from npm.",
      "For a signed dashboard, use [the integration kit contracts](" +
        site +
        "agent/compatibility.json). Verify the SHA-256 file against the downloaded archive before installing it outside the application. Match the requested measure and grouping before previewing. API requests per project use tenant-dashboard. Output tokens per model use ai-usage.",
      ...scenarioNames.map((name) => {
        const item = scenarioContract(name)!;
        return (
          "- `" +
          name +
          "` · sum `" +
          item.sum +
          "` by `" +
          item.groupBy +
          "` (" +
          item.units +
          ")."
        );
      }),
      "Run the integration CLI from the selected app directory. Add `--demo` only for a requested local sample with Docker Compose. Otherwise provision the dashboard on your service and wire a verified server session.",
      "    flashboard add tenant-dashboard --json",
      "Review the diff and dependency changes. Stop on conflicts. Confirm the exact digest before applying. Never use the demo identity in a deployed app.",
      "[Existing app instructions](" +
        docs +
        "cli-workflow) · [Skill](" +
        repo +
        "/tree/main/skills/flashboard)",
    ],
    "troubleshooting.md": [
      "# Diagnose an embedded chart",
      "## No matching project",
      "Run the preview from the intended npm app directory. Confirm the framework and lockfile. Keep modified files when undo reports a conflict.",
      "## A query was denied",
      "Check membership, session expiration, dataset and allowed origin on the backend. Reissue a scoped grant after authentication. Never widen tenant access to clear an error.",
      "## Ambiguous measure",
      "Identify the exact source column, units, aggregation, time zone and grain before generating a chart. Ask for a field mapping if multiple columns fit. Never guess whether an amount represents costs or paid invoices.",
      "## Unexpected total",
      "Compare one fixed day, time zone and workspace with the source. Check duplicate step IDs and missing costs. Treat an invoice as a separate measure.",
      "[Troubleshooting](" +
        docs +
        "troubleshooting) · [Trace a request](" +
        site +
        "embedded-analytics-observability/)",
    ],
  };
  for (const [file, lines] of Object.entries(markdown)) {
    await writeFile(resolve(dir, file), lines.join("\n\n") + "\n");
    files.push(file);
  }
  const index = resolve(out, "llms.txt");
  const marker = "\n## Agent resources\n\n";
  const summary =
    (await readFile(index, "utf8")).split(marker)[0] +
    marker +
    files
      .map((name) => "- [" + name + "](" + site + "agent/" + name + ")")
      .join("\n") +
    "\n- [Full website guide](" +
    site +
    "llms-full.txt)\n";
  await writeFile(index, summary);
  const content = [
    summary,
    ...Object.values(markdown).map((a) => a.join("\n\n")),
  ];
  for (const url of (await readFile(resolve(out, "sitemap.txt"), "utf8"))
    .trim()
    .split("\n")) {
    const dom = new JSDOM(
      await readFile(
        resolve(out, url.slice(site.length), "index.html"),
        "utf8",
      ),
    );
    const main = dom.window.document.querySelector("main");
    if (main) {
      main
        .querySelectorAll(
          "script,style,textarea,button,svg,select,[data-source]",
        )
        .forEach((el) => el.remove());
      const text = Array.from(
        main.querySelectorAll("h1,h2,h3,p,pre,li,summary"),
      )
        .filter((el) => !el.parentElement?.closest("li,pre"))
        .map((el) => el.textContent?.trim())
        .filter(Boolean);
      content.push(
        "## " +
          dom.window.document.title +
          "\n" +
          url +
          "\n\n" +
          text.join("\n\n"),
      );
    }
    dom.window.close();
  }
  await writeFile(resolve(out, "llms-full.txt"), content.join("\n\n") + "\n");
}
