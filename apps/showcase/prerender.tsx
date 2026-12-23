import React from "react";
import { execFileSync } from "node:child_process";
import { OrderGuide } from "./src/order-guide";
import { renderToString, renderToStaticMarkup } from "react-dom/server";
import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Figure } from "./src/figures";
import { Showcase, Header, Footer } from "./src/showcase";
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
const map: string[] = [];
async function page(
  slug: string,
  name: string,
  summary: string,
  body: string,
  interactive = false,
) {
  const sample = slug === "sample.html";
  const prefix = slug && !sample ? "../" : "./";
  const url = site + slug;
  const film = pages.find((p) => p.slug + "/" === slug)?.film;
  const data = slug
    ? {
        "@type": "TechArticle",
        headline: name,
        mainEntityOfPage: url,
        author: { "@type": "Organization", name: "FlashBoard", url: site },
        ...(film
          ? {
              relatedLink: repo + "/tree/main/examples/embedded-orders",
              image: site + film + ".jpg",
              video: {
                "@type": "VideoObject",
                name: name,
                description: summary,
                thumbnailUrl: site + film + ".jpg",
                contentUrl: site + film + ".mp4",
                duration: "PT18S",
                // First public deployment of both recordings, Pages run 51218268272.
                uploadDate: "2026-12-23T01:28:16Z",
              },
            }
          : {}),
        description: summary,
        url,
        about: { "@id": site + "#app" },
      }
    : {
        "@type": "SoftwareApplication",
        "@id": site + "#app",
        name: "FlashBoard",
        identifier: "NexusFox88/FlashBoard",
        url,
        description,
        softwareVersion: version,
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

      <link rel="icon" href={prefix + "favicon.svg"} />
      {sample ? (
        <meta name="robots" content="noindex,follow" />
      ) : (
        <>
          <link rel="canonical" href={url} />
          <meta property="og:title" content={name} />
          <meta property="og:type" content={slug ? "article" : "website"} />
          <meta property="og:description" content={summary} />
          <meta property="og:url" content={url} />
          <meta
            property="og:image"
            content={site + (film ?? "sales-overview") + ".jpg"}
          />
          <meta property="og:image:width" content={film ? "1600" : "1200"} />
          <meta property="og:image:height" content={film ? "900" : "630"} />
          <meta
            property="og:image:alt"
            content={
              film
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
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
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
  if (!p.steps) {
    await page(
      p.slug + "/",
      p.headline + " | FlashBoard",
      p.intro,
      renderToString(
        <OrderGuide single={p.slug === "react-embedded-analytics"} />,
      ),
      true,
    );
    continue;
  }
  const body = renderToStaticMarkup(
    <>
      <Header base="../" />
      <main className="guide">
        <Figure slug={p.slug} />
        <p className="eyebrow">{p.goal}</p>
        <h1>{p.name}</h1>
        <p>{p.intro}</p>
        {p.steps.map(([heading, body], i) => (
          <section key={heading}>
            <h2>
              <span>0{i + 1}</span> {heading}
            </h2>
            <p>{body}</p>
          </section>
        ))}
        {p.links.map(([label, path]) => (
          <a className="text-link" key={path} href={docs + path}>
            {label} ↗
          </a>
        ))}
      </main>
      <Footer base="../" />
    </>,
  );
  await page(p.slug + "/", p.name + " | FlashBoard", p.intro, body);
}
await writeFile(
  resolve(out, "sitemap.xml"),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    map.map((url) => "<url><loc>" + url + "</loc></url>").join("\n") +
    "\n</urlset>\n",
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
    "## Product",
    "",
    ...pages.map(
      (p) => "- [" + p.name + "](" + site + p.slug + "/) — " + p.intro,
    ),
    "",
    "## Resources",
    "- [SQLite, tenant policies and a single React chart](" +
      repo +
      "/tree/main/examples/embedded-orders)",
    "",
    "- [Documentation index](" + docs + "llms.txt)",
    "- [Skill](" + repo + "/tree/main/skills/flashboard)",
    "- [Source](" + repo + ")",
    "",
  ].join("\n"),
);
