import React from "react";
import { renderToString, renderToStaticMarkup } from "react-dom/server";
import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
  const data = slug
    ? {
        "@type": "TechArticle",
        headline: name,
        description: summary,
        url,
        about: { "@id": site + "#app" },
      }
    : {
        "@type": "SoftwareApplication",
        "@id": site + "#app",
        name: "FlashBoard",
        url,
        description,
        softwareVersion: version,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Cross-platform",
        license: repo + "/blob/main/LICENSE",
        sameAs: [repo, docs, "https://www.npmjs.com/package/@flash_board/cli"],
      };
  const head = renderToStaticMarkup(
    <>
      <title>{name}</title>
      <meta name="description" content={summary} />
      <meta name="theme-color" content="#0756b8" />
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
          <meta property="og:image" content={site + "dashboard.png"} />
          <meta
            property="og:image:alt"
            content="FlashBoard sample dashboard with revenue by country"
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
  const body = renderToStaticMarkup(
    <>
      <nav className="site-nav">
        <a className="logo" href="../">
          <img src="../logo.svg" alt="FlashBoard" />
        </a>
        <div>
          <a href="../#try">Demo</a>
          <a href={docs}>Docs</a>
          <a className="nav-github" href={repo}>
            GitHub ↗
          </a>
        </div>
      </nav>
      <main className="guide">
        <p className="eyebrow">FLASHBOARD / {p.goal.toUpperCase()}</p>
        <h1>{p.name}</h1>
        <p>{p.intro}</p>
        {p.steps.map(([heading, body], i) => (
          <section key={heading}>
            <h2>
              {i + 1}. {heading}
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
      <footer>
        <a href="../">FlashBoard</a>
        {pages
          .filter((x) => x !== p)
          .map((x) => (
            <a key={x.slug} href={"../" + x.slug + "/"}>
              {x.name}
            </a>
          ))}
      </footer>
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
await writeFile(
  resolve(out, "llms.txt"),
  [
    "# FlashBoard",
    "",
    "> " + description,
    "",
    "## Product",
    "",
    ...pages.map((p) => "- [" + p.name + "](" + site + p.slug + "/)"),
    "",
    "## Resources",
    "",
    "- [Documentation index](" + docs + "llms.txt)",
    "- [Skill](" + repo + "/tree/main/skills/flashboard)",
    "- [Source](" + repo + ")",
    "",
  ].join("\n"),
);
