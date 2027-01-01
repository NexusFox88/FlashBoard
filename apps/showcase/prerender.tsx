import {
  SdkPage,
  sdkPaths,
  sdkTitles,
  sdkDescriptions,
  sdkVersion,
} from "./src/sdk";
import { OpenMetrics } from "./src/open-metrics";
import { Built, builtTitles, builtDescriptions, builtPaths } from "./src/built";
import { buildRelay } from "./build-relay";
import { writeAgentIndex } from "./build-agent-index";
import { Studio } from "./src/studio";
import { UsageGuide } from "./src/usage-guide";
import {
  Directory,
  Compare,
  destinations,
  toolPages,
  integrationPages,
  comparisonPages,
  directories,
} from "./src/directory";
import { choices } from "./src/catalog";
import { Starter } from "./src/starters";
import { templates, recipes, pagePaths, pageSummaries } from "./src/recipes";
import { buildUsage } from "./build-usage";
import { buildStarters } from "./build-starters";
import { Library } from "./src/library";
import { buildRegistry } from "./build-registry";
import { RevenueGuide, testing, operations, sampleSource } from "./src/revenue";
import {
  BiGuide,
  guidePaths,
  guideSummaries,
  guideTitles,
  lab,
} from "./src/bi-guide";
import { StudioGuide } from "./src/studio-guide";
import { PortalGuide } from "./src/portal-guide";
import { McpGuide } from "./src/mcp-guide";
import { BuildGuide } from "./src/build-guide";
import React from "react";
import { JSDOM } from "jsdom";
import { execFileSync } from "node:child_process";
import { OrderGuide } from "./src/order-guide";
import { renderToString, renderToStaticMarkup } from "react-dom/server";
import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MetricGuide } from "./src/metric-guide";
import { Showcase } from "./src/showcase";
import { site, docs, pages, repo, title, description } from "./src/content";
import { version } from "./package.json";
const out = fileURLToPath(new URL("./dist/", import.meta.url));
const html = await readFile(resolve(out, "index.html"), "utf8");
const assets = html.match(
  /<(?:script type="module"|link rel="(?:modulepreload|stylesheet)")[^>]*>(?:<\/script>)?/g,
);
if (
  !assets?.some((a) => a.includes("script")) ||
  !assets.some((a) => a.includes("stylesheet"))
)
  throw Error("Missing built site assets");
await copyFile("docs/brand/logo-transparent.svg", resolve(out, "logo.svg"));
await copyFile(
  "docs/brand/tutorial-dashboard.png",
  resolve(out, "dashboard.png"),
);
// WebKit can ignore CSS filters on an SVG <image>. Set the mark color
// at build time and keep the original vendor path data unchanged.
const markColors: Record<string, string> = {
  claude: "#D96B46",
  postgresql: "#336791",
  clickhouse: "#F4BD00",
};
for (const key of [
  "postgresql",
  "mysql",
  "clickhouse",
  "duckdb",
  "trino",
  "sqlite",
  "claude",
  "openai",
]) {
  const file = key + ".svg";
  const source = "docs/brand/vendors/" + file;
  const color = markColors[key];
  if (color) {
    const svg = await readFile(source, "utf8");
    await writeFile(
      resolve(out, file),
      svg.replace("<svg ", `<svg fill="${color}" `),
    );
  } else {
    await copyFile(source, resolve(out, file));
  }
}
// Only package the public source files, even when a local .demo is running.
execFileSync(
  "tar",
  [
    "-czf",
    resolve(out, "embedded-orders.tar.gz"),
    "-C",
    "examples/embedded-orders",
    "README.md",
    ".gitignore",
    "package.json",
    "package-lock.json",
    "setup.mjs",
    "app.jsx",
    "app.css",
    "server.mjs",
    "verify.mjs",
    "index.html",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
execFileSync(
  "tar",
  [
    "-czf",
    resolve(out, "reviewed-metrics.tar.gz"),
    "-C",
    "examples/reviewed-metrics",
    "README.md",
    "package.json",
    "package-lock.json",
    "run.mjs",
    "fixture.mjs",
    "orders.sql",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
const bench = "examples/build-vs-embed";
const resultFile = resolve(bench, "results.json");
const trial = JSON.parse(await readFile(resultFile, "utf8"));
await copyFile(resultFile, resolve(out, "build-vs-embed.json"));
execFileSync(
  "tar",
  [
    "-czf",
    resolve(out, "build-vs-embed.tar.gz"),
    "-C",
    bench,
    "README.md",
    "package.json",
    "package-lock.json",
    "protocol.md",
    "orders.sql",
    "brief.txt",
    "direct.txt",
    "flashboard.txt",
    "author.mjs",
    "host.mjs",
    "replay.mjs",
    "measure.mjs",
    "results.json",
    "direct-gross.mjs",
    "direct-net.mjs",
    "flashboard-gross.mjs",
    "flashboard-net.mjs",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
const portalSource = repo + "/tree/main/examples/next-postgres";
execFileSync(
  "tar",
  [
    "-czf",
    resolve(out, "next-postgres.tar.gz"),
    "-C",
    "examples/next-postgres",
    "app/api/viewer/route.js",
    "app/page.jsx",
    "app/ResultSwitch.jsx",
    "app/RevenueViews.tsx",
    "http/client.py",
    "http/client.mjs",
    "http/client.sh",
    "app/result-switch.tsx",
    "app/result-view.tsx",
    "tsconfig.json",
    "app/layout.jsx",
    "app/style.css",
    "compose.yaml",
    "orders.sql",
    "package.json",
    "package-lock.json",
    ".gitignore",
    "next.config.mjs",
    "run.mjs",
    "verify.mjs",
    "provision.mjs",
    "README.md",
    "expected.json",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
await copyFile(
  "examples/next-postgres/expected.json",
  resolve(out, "next-postgres.json"),
);
const studio = repo + "/tree/main/examples/supabase";
execFileSync(
  "tar",
  [
    "-czf",
    resolve(out, "supabase.tar.gz"),
    "-C",
    "examples/supabase",
    "app/api/revenue/route.js",
    "app/layout.jsx",
    "app/page.jsx",
    "app/style.css",
    "components/report.jsx",
    "components/utils.ts",
    "components/ui/card.tsx",
    "components/ui/chart.tsx",
    "components/ui/table.tsx",
    "components/ui/LICENSE",
    "sample.json",
    "index.html",
    "preview.jsx",
    "vercel.json",
    "supabase.mjs",
    "postcss.config.mjs",
    "next.config.mjs",
    "tsconfig.json",
    "compose.yaml",
    "orders.sql",
    "run.mjs",
    "verify.mjs",
    "provision.mjs",
    "package.json",
    "package-lock.json",
    "README.md",
    "LICENSE",
    ".gitignore",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
const registry = await buildRegistry(out);
execFileSync(
  "tar",
  [
    "-czf",
    resolve(out, "refund-test.tar.gz"),
    "-C",
    "examples/metric-review",
    "replay.mjs",
    "check.mjs",
    "fixture.mjs",
    "ledger.sql",
    "verify.mjs",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
const map: string[] = [];
const feed = site + "cases.atom";
const entries: string[] = [];
// Use the article revision, never the build time or an unrelated commit.
const caseUpdated = "2026-12-26T08:40:00Z";
const caseUrls = new Set(
  [testing, operations].map((slug) => site + slug + "/"),
);
const xml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const guideDate = "2026-12-28T08:23:00Z";
const updatedExamples = new Set([
  "learn/react-token-cost/",
  "learn/tenant-safe-react-dashboard/",
  "templates/ai-usage/",
  "templates/customer-portal/",
]);
const updatedAt = (slug: string) =>
  updatedExamples.has(slug) ? guideDate : "2026-12-28T01:25:00Z";
function articleEntry(url: string, body: string, updated = caseUpdated) {
  const d = new JSDOM(body, { url }).window.document;
  const article = d.querySelector("main")!;
  // Keep the visible instructions, SQL and exact commands, without player UI.
  const content = Array.from(article.querySelectorAll("h2,h3,p,ol,pre,table"))
    .map((el) => {
      for (const a of el.querySelectorAll("a")) a.setAttribute("href", a.href);
      return el.outerHTML;
    })
    .join("\n");
  return `<entry>
 <id>${xml(url)}</id><title>${xml(article.querySelector("h1")!.textContent!)}</title>
 <updated>${updated}</updated>
 <link rel="alternate" type="text/html" href="${xml(url)}"/>
 <content type="html">${xml(content)}</content>
 </entry>`;
}
async function page(
  slug: string,
  name: string,
  summary: string,
  body: string,
  interactive = false,
) {
  const templatePage =
    slug === "blog/" || pagePaths.includes(slug) || slug === "components/";
  const sample = slug === "sample.html";
  const tool = toolPages.find((p) => p.path === slug);
  const cover = sdkPaths.includes(slug)
    ? "sdk-nextjs"
    : builtPaths.includes(slug)
      ? "relay/share"
      : tool ||
          integrationPages.some((p) => p.path === slug) ||
          slug === "compare/"
        ? "media/" + slug.split("/").at(-2) + "-share"
        : undefined;
  const prefix =
    slug && !sample
      ? "../".repeat(slug.split("/").filter(Boolean).length)
      : "./";
  const url = site + slug;
  const translations = sdkPaths.includes(slug)
    ? sdkPaths.filter(
        (path) => path.replace(/^zh\//, "") === slug.replace(/^zh\//, ""),
      )
    : builtPaths.includes(slug)
      ? builtPaths
      : guidePaths;
  const translated = translations.includes(slug);
  const language = slug === translations[1] ? "zh-Hans" : "en";
  if (caseUrls.has(url)) entries.push(articleEntry(url, body));
  const film = pages.find((p) => p.slug + "/" === slug)?.film;
  const guard = film === "revenue-guard";
  const study = film === "build-vs-embed";
  const metric = film === "metric-review";
  const data = slug
    ? {
        "@type": tool
          ? "WebApplication"
          : directories.some((p) => p.path === slug) || slug === "blog/"
            ? "CollectionPage"
            : slug.startsWith("learn/") ||
                slug.endsWith("recharts-platform-ranking/")
              ? "BlogPosting"
              : "TechArticle",
        ...(slug.startsWith("learn/") || updatedExamples.has(slug)
          ? { dateModified: updatedAt(slug) }
          : {}),
        ...(tool
          ? {
              name,
              applicationCategory: "DeveloperApplication",
              operatingSystem: "Web",
              offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
            }
          : {}),
        ...(builtPaths.includes(slug)
          ? {
              inLanguage: language,
              datePublished: "2026-12-29",
              dateModified: builtDate,
              citation: "https://github.com/Zebrix-Group/pulsix-grid/pull/33",
              relatedLink:
                "https://github.com/NexusFox88/nextjs-ai-usage-dashboard",
              about: {
                "@type": "SoftwareApplication",
                name: "Relay",
                operatingSystem: "Node.js",
                applicationCategory: "DeveloperApplication",
                url: site + "relay/",
                softwareVersion: "0.1.0",
                downloadUrl:
                  "https://github.com/NexusFox88/relay-ai-usage-dashboard/releases/tag/v0.1.0",
                offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
              },
              hasPart: {
                "@type": "SoftwareSourceCode",
                codeRepository:
                  "https://github.com/NexusFox88/relay-ai-usage-dashboard",
                programmingLanguage: "JavaScript",
                url: site + "relay/relay.tar.gz",
              },
            }
          : sdkPaths.includes(slug)
            ? {
                inLanguage: language,
                dateModified: sdkUpdated(slug),
                about: {
                  "@type": "SoftwareApplication",
                  name: "FlashBoard SDK",
                  applicationCategory: "DeveloperApplication",
                  operatingSystem: "Node.js",
                  softwareVersion: slug.endsWith("flashboard-vs-drizzle-cube/")
                    ? "0.3.0"
                    : sdkVersion,
                  downloadUrl: "https://www.npmjs.com/package/@flash_board/sdk",
                  offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
                },
              }
            : translated
              ? {
                  inLanguage: language,
                  datePublished: "2026-12-29",
                  relatedLink: lab,
                  citation: [
                    docs + "mcp-integration",
                    "https://superset.apache.org/admin-docs/configuration/mcp-server/",
                    "https://www.metabase.com/docs/latest/ai/mcp",
                  ],
                }
              : {}),
        headline: name,
        mainEntityOfPage: url,
        author: { "@type": "Organization", name: "FlashBoard", url: site },
        ...(pages.slice(7, 10).some((p) => p.slug + "/" === slug)
          ? {
              relatedLink: studio,
              hasPart: {
                "@type": "SoftwareSourceCode",
                codeRepository: studio,
                programmingLanguage: "JavaScript",
                url: site + "supabase.tar.gz",
              },
            }
          : {}),
        ...(pages.slice(5, 7).some((p) => p.slug + "/" === slug)
          ? {
              relatedLink: portalSource,
              hasPart: {
                "@type": "SoftwareSourceCode",
                codeRepository: portalSource,
                programmingLanguage: "JavaScript",
                runtimePlatform: "Node.js",
                url: site + "next-postgres.tar.gz",
              },
              citation: site + "next-postgres.json",
            }
          : {}),
        ...(slug === operations + "/" ? { relatedLink: sampleSource } : {}),
        ...(film
          ? {
              relatedLink: guard
                ? sampleSource
                : repo +
                  "/tree/main/examples/" +
                  (study
                    ? "build-vs-embed"
                    : metric
                      ? "reviewed-metrics"
                      : "embedded-orders"),
              image: site + film + ".jpg",
              video: {
                "@type": "VideoObject",
                name: name,
                description: summary,
                thumbnailUrl: site + film + ".jpg",
                contentUrl: site + film + ".mp4",
                duration: guard
                  ? "PT60S"
                  : study
                    ? "PT36S"
                    : metric
                      ? "PT30S"
                      : "PT18S",
                // First release dates for the review and the two orders recordings.
                uploadDate: guard
                  ? "2026-12-26T05:00:00Z"
                  : study
                    ? "2026-12-23T05:43:00Z"
                    : metric
                      ? "2026-12-23T04:29:00Z"
                      : "2026-12-23T01:28:16Z",
              },
            }
          : {}),
        description: summary,
        url,
        about: {
          "@type": "SoftwareApplication",
          "@id": site + "#app",
          name: "FlashBoard",
          url: site,
        },
      }
    : {
        "@type": "SoftwareApplication",
        "@id": site + "#app",
        name: "FlashBoard",
        identifier: "NexusFox88/FlashBoard",
        alternateName: "FlashBoard embedded analytics",
        mainEntityOfPage: url,
        subjectOf: repo + "/tree/main/docs",
        url,
        description,
        image: site + "logo.svg",
        softwareHelp: docs,
        downloadUrl: repo + "/releases/tag/v" + version,
        softwareVersion: version,
        hasPart: ["client", "react", "cli", "schema"].map((pkg) => ({
          "@type": "SoftwareSourceCode",
          name: "@flash_board/" + pkg,
          codeRepository: repo + "/tree/main/packages/" + pkg,
          url: "https://www.npmjs.com/package/@flash_board/" + pkg,
        })),
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Cross-platform",
        license: repo + "/blob/main/LICENSE",
        sameAs: [
          repo,
          docs,
          "https://www.skills.sh/nexusfox88/flashboard/flashboard",
          "https://www.npmjs.com/package/@flash_board/cli",
        ],
      };
  const head = renderToStaticMarkup(
    <>
      <title>{name}</title>
      <meta name="description" content={summary} />
      <meta name="theme-color" content="#fdfdfb" />

      <link rel="icon" href={prefix + "favicon.svg?v=2"} />
      {sample ? (
        <meta name="robots" content="noindex,follow" />
      ) : (
        <>
          <link rel="canonical" href={url} />
          {translated &&
            ["en", "zh-Hans", "x-default"].map((lang) => (
              <link
                key={lang}
                rel="alternate"
                hrefLang={lang}
                href={site + translations[lang === "zh-Hans" ? 1 : 0]}
              />
            ))}
          <link
            rel="alternate"
            type="application/atom+xml"
            title="FlashBoard engineering examples"
            href={feed}
          />
          <link
            rel="help"
            type="text/plain"
            title="FlashBoard documentation index"
            href={site + "llms.txt"}
          />
          <link
            rel="alternate"
            type="application/atom+xml"
            href={site + "guides.atom"}
            title="FlashBoard React guides"
          />
          <meta property="og:site_name" content="FlashBoard" />
          <meta property="og:title" content={name} />
          <meta property="og:type" content={slug ? "article" : "website"} />
          <meta property="og:description" content={summary} />
          <meta property="og:url" content={url} />
          <meta
            property="og:image"
            content={
              site +
              (cover ??
                (templatePage ? "studio/cover" : (film ?? "sales-overview"))) +
              ".jpg"
            }
          />
          <meta property="og:image:width" content={film ? "1600" : "1200"} />
          <meta property="og:image:height" content={film ? "900" : "630"} />
          <meta
            property="og:image:alt"
            content={
              film || templatePage || cover
                ? name
                : "FlashBoard sample dashboard with revenue by country"
            }
          />
          <meta name="twitter:card" content="summary_large_image" />
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify({
                "@context": "https://schema.org",
                ...data,
              }).replaceAll("<", "\\u003c"),
            }}
          />
        </>
      )}
    </>,
  );
  const files = assets!
    .filter((a) => interactive || a.includes("stylesheet"))
    .map((a) => a.replaceAll('"./assets/', '"' + prefix + "assets/"))
    .join("\n");
  if (!sample) map.push(url);
  const dir = resolve(out, sample ? "" : slug);
  await mkdir(dir, { recursive: true });
  await writeFile(
    resolve(dir, sample ? slug : "index.html"),
    '<!doctype html><html lang="' +
      language +
      '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      head +
      files +
      '</head><body><div id="root">' +
      body +
      "</div></body></html>",
  );
}
await page("", title, description, renderToString(<Showcase />), true);
await page(
  "sample.html",
  "Interactive sample · FlashBoard",
  "Explore synthetic orders and download CSV.",
  "<noscript>Enable JavaScript for interactive filtering.</noscript>",
  true,
);
for (const p of pages) {
  await page(
    p.slug + "/",
    p.headline + " | FlashBoard",
    p.intro,
    renderToString(
      p.slug === testing || p.slug === operations ? (
        <RevenueGuide ops={p.slug === operations} />
      ) : pages.slice(7).includes(p) ? (
        <StudioGuide slug={p.slug} />
      ) : pages.slice(5, 7).includes(p) ? (
        <PortalGuide custom={p.slug === "headless-embedded-analytics"} />
      ) : p.slug === "embedded-analytics-mcp" ? (
        <McpGuide />
      ) : p.slug === "build-vs-embed" ? (
        <BuildGuide results={trial} />
      ) : p.slug === "analytics-as-code" ? (
        <MetricGuide />
      ) : (
        <OrderGuide single={p.slug === "react-embedded-analytics"} />
      ),
    ),
    p.slug !== "build-vs-embed",
  );
}
await page(
  "components/",
  "React analytics components and shadcn registry | FlashBoard",
  "Browse React charts, KPIs and reports. Install with shadcn or copy the MIT source. Start with your own data.",
  renderToString(<Library />),
  true,
);
for (const item of registry) {
  const { files } = JSON.parse(
    await readFile(resolve(out, "r", item.name + ".json"), "utf8"),
  );
  await page(
    "components/" + item.name + "/",
    item.title + " · React component | FlashBoard",
    item.description + " Install with shadcn or copy the React source.",
    renderToString(<Library id={item.name} files={files} />),
    true,
  );
}
const guides: string[] = [];
// Only advance these timestamps when the corresponding public content changes.
const sdkDate = "2026-12-31T13:53:01Z";
const rankingDate = "2027-01-01T11:16:00Z";
const sdkUpdated = (path: string) =>
  path.endsWith("recharts-platform-ranking/") ? rankingDate : sdkDate;
const builtDate = sdkDate;
const studyDate = "2026-12-29T08:19:00Z";
await buildRelay(out);
map.push(site + "relay/");
const snapshot = JSON.parse(
  process.env.PUBLIC_METRICS_FILE
    ? await readFile(process.env.PUBLIC_METRICS_FILE, "utf8")
    : execFileSync(process.execPath, ["examples/open-metrics/collect.mjs"], {
        encoding: "utf8",
      }),
);
await page(
  "open-metrics/",
  "Open metrics · FlashBoard and Relay",
  "Inspect npm downloads, GitHub stars, forks and release downloads. Compare daily package activity and download the public data.",
  renderToString(<OpenMetrics data={snapshot} />),
  true,
);
await writeFile(
  resolve(out, "open-metrics/snapshot.json"),
  JSON.stringify(snapshot) + "\n",
);
for (const [i, path] of builtPaths.entries()) {
  const body = renderToStaticMarkup(<Built zh={i === 1} />);
  await page(
    path,
    builtTitles[i] + " | Built with FlashBoard",
    builtDescriptions[i],
    body,
  );
  guides.push(articleEntry(site + path, body, builtDate));
}
execFileSync(
  "tar",
  [
    "-czf",
    resolve(out, "nextjs-drizzle-comparison.tar.gz"),
    "-C",
    resolve("examples/nextjs-drizzle-comparison"),
    "README.md",
    "run.sh",
    "seed.sql",
    "stats.mjs",
    "overlay/app/(dashboard)/dashboard/analytics/page.tsx",
    "overlay/app/(dashboard)/dashboard/compare/page.tsx",
    "overlay/app/api/cube/route.ts",
    "overlay/app/api/flashboard/route.ts",
    "overlay/check.mjs",
    "overlay/compare/access.ts",
    "overlay/flashboard/Report.tsx",
    "overlay/flashboard/server.ts",
    "overlay/flashboard/model.ts",
    "overlay/package.json",
    "overlay/package-lock.json",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
execFileSync(
  "tar",
  [
    "-czf",
    resolve(out, "platform-ranking.tar.gz"),
    "-C",
    "examples/platform-ranking",
    "README.md",
    "package.json",
    "package-lock.json",
    "app.jsx",
    "server.mjs",
    "style.css",
    "ranking.mjs",
    "fixture.mjs",
    "scores.json",
    "bearer.mjs",
    "ranking.test.mjs",
    "browser.mjs",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
for (const [i, path] of sdkPaths.entries()) {
  const body = renderToString(
    <SdkPage zh={i % 2 === 1} section={i - (i % 2)} />,
  );
  await page(
    path,
    sdkTitles[i] + " | FlashBoard SDK",
    sdkDescriptions[i],
    body,
    true,
  );
  guides.push(articleEntry(site + path, body, sdkUpdated(path)));
}
for (const [i, path] of guidePaths.entries()) {
  const body = renderToStaticMarkup(<BiGuide zh={i === 1} />);
  await page(path, guideTitles[i] + " | FlashBoard", guideSummaries[i], body);
  guides.push(articleEntry(site + path, body, studyDate));
}
for (const slug of pagePaths) {
  const guide = recipes.find((r) => "learn/" + r.slug + "/" === slug);
  const id = guide?.template ?? (slug.split("/")[1] as keyof typeof templates);
  const [title, description] = templates[id];
  const body = renderToString(<Starter slug={slug} />);
  await page(
    slug,
    (guide?.title ??
      title + (title.endsWith("for React") ? "" : " · React template")) +
      " | FlashBoard",
    guide?.intro ?? pageSummaries[id] ?? description,
    body,
    true,
  );
  if (
    guide &&
    !["sales-analytics", "result-switch"].includes(guide.component)
  ) {
    await writeFile(resolve(out, slug, "check.ts"), guide.code + "\n");
  }
  if (guide) guides.push(articleEntry(site + slug, body, updatedAt(slug)));
}
await page(
  "blog/",
  "Engineering blog | FlashBoard",
  "Interactive examples for developers building customer dashboards. Reconcile usage costs, handle tenant switches and check the numbers behind a chart.",
  renderToString(<Starter slug="blog/" />),
  true,
);
for (const item of toolPages)
  await page(
    item.path,
    item.name + " | FlashBoard",
    item.intro,
    renderToString(<Studio mode={item.id} />),
    true,
  );
for (const item of directories)
  await page(
    item.path,
    item.name + " | FlashBoard",
    item.intro,
    renderToStaticMarkup(<Directory {...item} />),
  );
const example = "../../examples/customer-usage/sample.mjs";
const { sample, workspaces } = await import(example);
const results = await Promise.all(
  workspaces.map((_: string, i: number) => sample(i)),
);
for (const [index, item] of integrationPages.entries())
  await page(
    item.path,
    item.name + " | FlashBoard",
    item.intro,
    renderToStaticMarkup(
      <UsageGuide index={index} accounts={workspaces} results={results} />,
    ),
  );
for (const [index, item] of comparisonPages.entries())
  await page(
    item.path,
    item.name,
    item.intro,
    renderToStaticMarkup(<Compare choice={choices[index]} />),
  );
await buildStarters(out);
await buildUsage(out);
const tenantDir = resolve(out, "templates/tenant-starter");
await mkdir(tenantDir, { recursive: true });
execFileSync(
  "tar",
  [
    "-czf",
    resolve(tenantDir, "project.tar.gz"),
    "-C",
    "examples/tenant-starter",
    "package.json",
    "package-lock.json",
    "README.md",
    "LICENSE",
    "compose.yaml",
    "run.mjs",
    "host.mjs",
    "setup.mjs",
    "verify.mjs",
    "index.html",
    "app.js",
    "styles.css",
  ],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
execFileSync(
  "tar",
  ["-czf", resolve(out, "dashboard-media.tar.gz"), "-C", out, "studio"],
  { env: { ...process.env, COPYFILE_DISABLE: "1" } },
);
await writeFile(
  resolve(out, "guides.atom"),
  `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<id>${site}guides.atom</id><title>FlashBoard embedded BI guides</title>
<link rel="self" href="${site}guides.atom"/><link href="${site}blog/"/>
<author><name>FlashBoard</name></author><updated>${[rankingDate, sdkDate, builtDate, studyDate, guideDate, caseUpdated].sort().at(-1)}</updated>
${guides.join("\n")}
</feed>`,
);
await writeFile(
  resolve(out, "sitemap.xml"),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    map
      .map(
        (url) =>
          "<url><loc>" +
          xml(url) +
          "</loc>" +
          (url === site + "open-metrics/"
            ? "<lastmod>" + snapshot.capturedAt + "</lastmod>"
            : url === site || sdkPaths.includes(url.slice(site.length))
              ? "<lastmod>" + sdkUpdated(url.slice(site.length)) + "</lastmod>"
              : url === site + "blog/"
                ? "<lastmod>" + rankingDate + "</lastmod>"
                : builtPaths.includes(url.slice(site.length))
                  ? "<lastmod>" + builtDate + "</lastmod>"
                  : ["open-source-embedded-analytics/", ...guidePaths].includes(
                        url.slice(site.length),
                      )
                    ? "<lastmod>" + studyDate + "</lastmod>"
                    : updatedExamples.has(url.slice(site.length))
                      ? "<lastmod>" + guideDate + "</lastmod>"
                      : caseUrls.has(url)
                        ? "<lastmod>" + caseUpdated + "</lastmod>"
                        : "") +
          "</url>",
      )
      .join("\n") +
    "\n</urlset>\n",
);
await writeFile(
  resolve(out, "cases.atom"),
  `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
 <id>${feed}</id><title>FlashBoard engineering examples</title>
 <updated>${caseUpdated}</updated>
 <author><name>FlashBoard</name></author>
 <link rel="self" href="${feed}"/><link rel="alternate" href="${site}"/>
 ${entries.join("\n")}
</feed>
`,
);
// A plain-text sitemap lets Search Console test retrieval separately from XML parsing.
await writeFile(resolve(out, "sitemap.txt"), map.join("\n") + "\n");
await writeFile(
  resolve(out, "llms.txt"),
  [
    "# FlashBoard",
    "",
    "> " + description,
    "",
    "[FlashBoard embedded analytics](" +
      site +
      ") is maintained in [NexusFox88/FlashBoard](" +
      repo +
      "). The npm packages use the @flash_board scope.",
    "",
    "- [Open metrics](" +
      site +
      "open-metrics/) — Public npm and GitHub activity. Download " +
      site +
      "open-metrics/snapshot.json",
    "- [Relay interactive AI usage dashboard](" +
      site +
      "relay/) — Replay one synthetic request. Install with npm create @flash_board/relay@latest my-relay.",
    "- [Next.js AI SDK usage tracking with PostgreSQL](https://github.com/NexusFox88/nextjs-ai-usage-dashboard) — Record final token counts under a verified workspace.",
    ...builtPaths.map(
      (path, i) =>
        "- [" +
        builtTitles[i] +
        "](" +
        site +
        path +
        ") — " +
        builtDescriptions[i],
    ),
    ...sdkPaths.map(
      (path, i) =>
        "- [" + sdkTitles[i] + "](" + site + path + ") — " + sdkDescriptions[i],
    ),
    ...guidePaths.map(
      (path, i) => "- [" + guideTitles[i] + "](" + site + path + ")",
    ),
    "## Tools, integrations and engineering decisions",
    ...destinations.map((p) => "- [" + p.name + "](" + site + p.path + ")"),
    "",
    "## Dashboard templates and implementation guides",
    "- [Engineering blog](" + site + "blog/)",
    ...Object.entries(templates).map(
      ([slug, [name]]) =>
        "- [" + name + "](" + site + "templates/" + slug + "/)",
    ),
    ...recipes.map(
      (r) => "- [" + r.title + "](" + site + "learn/" + r.slug + "/)",
    ),
    "",
    "## React components",
    "- [Component catalog](" +
      site +
      "components/) · [shadcn registry](" +
      site +
      "r/registry.json)",
    ...registry.map(
      (i) =>
        "- [" +
        i.title +
        "](" +
        site +
        "components/" +
        i.name +
        "/) — " +
        i.description,
    ),
    "",
    "## Runnable examples",
    "- [Reconcile PostgreSQL with Langfuse](" +
      site +
      "templates/ai-usage/#langfuse) — Test an exclusive UTC cutoff and a one-token discrepancy in Next.js.",
    "- [Switch Clerk organizations](" +
      site +
      "templates/customer-portal/#clerk) — Run the two-workspace Playwright check, then test membership removal separately.",
    "- [Embedded dashboard checks and request tracing](" +
      feed +
      ") — Atom feed with readable SQL, Docker commands and source links.",
    "",
    "## Integration questions",
    "- [How can a coding agent add a dashboard without receiving the database password?](" +
      docs +
      "agent-embedding) — separate the author, issuer and viewer. Test the signed-in and signed-out paths.",
    "- [How can ECharts and a React table share a single metric query?](" +
      docs +
      "query-analytics) — queryAnalytics, PostgreSQL statement counts and a reusable renderer.",
    "",
    "## Product",
    "",
    ...pages.map(
      (p) => "- [" + p.name + "](" + site + p.slug + "/) — " + p.intro,
    ),
    "",
    "## Resources",
    "- [React ECharts and table switch](" +
      site +
      "r/result-switch.json) — shadcn source component for grouped rows. [Test the Next.js App Router and PostgreSQL tenant boundary](" +
      site +
      "nextjs-postgres-embedded-analytics/).",
    "- [React task analytics block](" +
      site +
      "r/task-analytics.json) — install with shadcn in an existing app.",
    "- [Complete documentation in Markdown](" + docs + "llms-full.txt)",
    "- [Source index on GitHub](" + repo + "/tree/main/docs)",
    "- [Supabase Auth + Postgres, Recharts and shadcn/ui starter](" +
      studio +
      ") — run three logins against the Data API and the embedded chart. [Download](" +
      site +
      "supabase.tar.gz)",
    "- [Create an embed session](" +
      docs +
      "create-embed-session) · [Revoke a session](" +
      docs +
      "revoke-embed-session) · [Query a chart](" +
      docs +
      "query-chart)",
    "- [Next.js App Router and PostgreSQL example](" +
      portalSource +
      ") — tenant-scoped iframe and React ECharts from one semantic metric. [Browser assertions](" +
      site +
      "next-postgres.json)",
    "- [SQLite, tenant policies and a single React chart](" +
      repo +
      "/tree/main/examples/embedded-orders)",
    "",
    "- [Run a metric review and rollback](" +
      repo +
      "/tree/main/examples/reviewed-metrics)",
    "- [Codex build vs embed measurements](" + site + "build-vs-embed.json)",
    "- [Documentation index](" + docs + "llms.txt)",
    "- [Skill](" + repo + "/tree/main/skills/flashboard)",
    "- [Source](" + repo + ")",
    "",
    await readFile("docs/site/llms.txt", "utf8").then((index) =>
      index.slice(index.indexOf("## Start here")),
    ),
  ].join("\n"),
);
await writeAgentIndex(out);
