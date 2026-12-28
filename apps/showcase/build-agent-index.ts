import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { site, docs, pages, repo } from "./src/content";
import { sources } from "./src/catalog";
import { templates } from "./src/recipes";
import { destinations } from "./src/directory";
import { version } from "./package.json";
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
      integrationKit: {
        archive: site + "flashboard-add.tgz",
        checksum: site + "flashboard-add.tgz.sha256",
        presets: [
          "ai-usage",
          "customer-analytics",
          "revenue",
          "tenant-dashboard",
        ],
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
