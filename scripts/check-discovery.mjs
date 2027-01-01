import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { JSDOM } from "jsdom";
import { verifyAudit } from "./discovery-audit.mjs";
const docsConfig = JSON.parse(await readFile("docs/site/docs.json", "utf8"));
const routes = docsConfig.navigation.groups.flatMap((group) => group.pages);
const embedPages = (await readdir("docs/embed"))
  .filter((name) => name.endsWith(".md"))
  .map((name) => name.slice(0, -3))
  .sort();
const live = process.argv.includes("--live");
const site = "https://nexusfox88.github.io/FlashBoard/";
const docs = "https://flashboard.mintlify.app/";
const skill = "https://www.skills.sh/nexusfox88/flashboard/flashboard";
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const { registryVersion: cliVersion } = JSON.parse(
  await readFile("packages/cli/package.json", "utf8"),
);
const releaseUrl =
  "https://github.com/NexusFox88/FlashBoard/releases/tag/v" + version;
const report = {
  at: new Date().toISOString(),
  live,
  pages: [],
  documents: [],
  external: {},
  failures: [],
};
const html = (s, url) => new JSDOM(s, { url }).window.document;
async function remote(url, accept) {
  for (let n = 0; ; n++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: accept ? { Accept: accept } : {},
      });
      if (accept)
        assert.equal(
          res.headers.get("content-type")?.split(";")[0],
          accept,
          url,
        );
      assert(res.ok, "HTTP " + res.status + " for " + url);
      assert.equal(res.url, url);
      assert(
        !/noindex/i.test(res.headers.get("x-robots-tag") ?? ""),
        "X-Robots-Tag excludes " + url,
      );
      return await res.text();
    } catch (e) {
      if (n === 2) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (n + 1)));
    }
  }
}
const product = (path) =>
  live
    ? remote(site + path)
    : readFile(
        "apps/showcase/dist/" +
          (path.endsWith("/") || !path ? path + "index.html" : path),
        "utf8",
      );
const locs = (s) =>
  [
    ...new JSDOM(s, {
      contentType: "text/xml",
    }).window.document.querySelectorAll("loc"),
  ].map((l) => l.textContent);
function canonical(d, url) {
  assert.deepEqual(
    [...d.querySelectorAll('link[rel="canonical"]')].map((x) => x.href),
    [url],
  );
  for (const el of d.querySelectorAll(
    'meta[name="robots"],meta[name="googlebot"]',
  ))
    assert(!/noindex|none/i.test(el.content), url);
}
async function check(label, fn) {
  try {
    await fn();
  } catch (e) {
    report.failures.push(label + " " + e.message.slice(0, 180));
  }
}
await check("product", async () => {
  const expected = [
    site,
    ...[
      "multi-tenant-analytics",
      "react-embedded-analytics",
      "analytics-as-code",
      "build-vs-embed",
      "embedded-analytics-mcp",
      "nextjs-postgres-embedded-analytics",
      "headless-embedded-analytics",
      "supabase-embedded-analytics",
      "recharts-embedded-dashboard",
      "shadcn-dashboard-template",
      "open-source-embedded-analytics",
      "testing-embedded-analytics",
      "embedded-analytics-observability",
    ].map((x) => site + x + "/"),
  ];
  const registry = JSON.parse(await product("r/registry.json"));
  const names = registry.items.map((i) => i.name);
  assert.deepEqual(
    names,
    "result-switch task-analytics revenue-card comparison-card kpi-grid time-series breakdown date-range comparison-picker dimension-filter drilldown-drawer metric-explanation csv-export funnel cohort saas-overview sales-analytics customer-activity usage-analytics".split(
      " ",
    ),
  );
  const components = site + "components/";
  const studio = [
    ..."saas-revenue product-analytics ai-usage customer-portal"
      .split(" ")
      .map((s) => "templates/" + s + "/"),
    ..."react-token-cost tenant-safe-react-dashboard react-saas-mrr react-cohort-retention react-conversion-funnel react-echarts-table"
      .split(" ")
      .map((s) => "learn/" + s + "/"),
  ];
  const all = [
    ...expected,
    components,
    ...names.map((id) => components + id + "/"),
    site + "relay/",
    site + "open-metrics/",
    site + "built-with-flashboard/",
    site + "zh/built-with-flashboard/",
    site + "nextjs-embedded-analytics/",
    site + "zh/nextjs-embedded-analytics/",
    site + "sdk-sandbox/",
    site + "zh/sdk-sandbox/",
    site + "flashboard-vs-drizzle-cube/",
    site + "zh/flashboard-vs-drizzle-cube/",
    site + "recharts-platform-ranking/",
    site + "zh/recharts-platform-ranking/",
    site + "agent-friendly-embedded-bi/",
    site + "zh/agent-friendly-embedded-bi/",
    ...studio.map((s) => site + s),
    site + "blog/",
    ...[
      "playground",
      "tools/json-to-chart",
      "tools/csv-to-dashboard",
      "tools/ai-usage-dashboard",
      "tools/react-chart-generator",
      "tools",
      "integrations",
      "compare",
      "solutions",
      "media",
      ..."vercel-ai-sdk langfuse litellm supabase clerk stripe"
        .split(" ")
        .map((x) => "integrations/" + x),
      ..."metabase embeddable cube lightdash superset in-house"
        .split(" ")
        .map((x) => "compare/" + x),
    ].map((s) => site + s + "/"),
  ];
  assert.deepEqual(locs(await product("sitemap.xml")), all);
  assert.deepEqual((await product("sitemap.txt")).trim().split("\n"), all);
  for (const path of ["relay/", "open-metrics/"])
    canonical(html(await product(path), site + path), site + path);
  const index = await product("llms.txt");
  const catalog = html(await product("components/"), components);
  canonical(catalog, components);
  const atom = await product("guides.atom");
  const blog = html(await product("blog/"), site + "blog/");
  canonical(blog, site + "blog/");
  assert(index.includes(site + "blog/"));
  for (const [lang, prefix] of [
    ["en", ""],
    ["zh-Hans", "zh/"],
  ]) {
    for (const slug of [
      "sdk-sandbox/",
      "flashboard-vs-drizzle-cube/",
      "recharts-platform-ranking/",
    ]) {
      const url = site + prefix + slug;
      const doc = html(await product(prefix + slug), url);
      canonical(doc, url);
      const targets =
        slug === "sdk-sandbox/"
          ? ["tools/", "components/"]
          : slug === "recharts-platform-ranking/"
            ? ["blog/", "platform-ranking.tar.gz"]
            : ["compare/", "compare/in-house/"];
      for (const target of targets)
        assert(
          [...doc.querySelectorAll("main a[href]")].some(
            (a) => a.href === site + target,
          ),
          url + " missing " + target,
        );
      assert.equal(doc.documentElement.lang, lang);
      assert.equal(
        doc.querySelector('link[hreflang="zh-Hans"]').href,
        site + "zh/" + slug,
      );
      assert.equal(doc.querySelector('link[hreflang="en"]').href, site + slug);
      assert(index.includes(url) && atom.includes(url));
    }
    const sdkPath = prefix + "nextjs-embedded-analytics/";
    const sdk = html(await product(sdkPath), site + sdkPath);
    canonical(sdk, site + sdkPath);
    assert(sdk.querySelector("main #reuse"));
    assert(sdk.querySelector("main #orders")?.textContent.includes("14%"));
    assert(
      sdk.querySelector("main article")?.textContent.includes("inspect --json"),
    );
    assert(
      sdk
        .querySelector("main article")
        ?.textContent.includes("@flash_board/sdk/headless"),
    );
    assert(
      [...sdk.querySelectorAll("main a[href]")].some(
        (a) => a.href === site + "integrations/",
      ),
    );
    assert(sdk.querySelector('main a[href$="/examples/business-queries"]'));
    assert.equal(sdk.documentElement.lang, lang);
    assert.equal(
      sdk.querySelector('link[hreflang="zh-Hans"]').href,
      site + "zh/nextjs-embedded-analytics/",
    );
    assert(index.includes(site + sdkPath) && atom.includes(site + sdkPath));
    assert(
      sdk
        .querySelector("[data-sdk] code")
        .textContent.includes("@flash_board/sdk@0.7.0 add"),
    );
    const slug = prefix + "built-with-flashboard/";
    const d = html(await product(slug), site + slug);
    canonical(d, site + slug);
    assert.equal(d.documentElement.lang, lang);
    assert.equal(
      d.querySelector('link[hreflang="en"]').href,
      site + "built-with-flashboard/",
    );
    assert.equal(
      d.querySelector('link[hreflang="zh-Hans"]').href,
      site + "zh/built-with-flashboard/",
    );
    assert(
      atom.includes(site + slug) &&
        index.includes(site + slug) &&
        [...blog.links].some((a) => a.href === site + slug),
    );
    assert([...d.links].some((a) => a.href === site + "relay/relay.tar.gz"));
  }
  const versions = {
    en: site + "agent-friendly-embedded-bi/",
    "zh-Hans": site + "zh/agent-friendly-embedded-bi/",
  };
  for (const [lang, url] of Object.entries(versions)) {
    const d = html(await product(url.slice(site.length)), url);
    canonical(d, url);
    assert.equal(d.documentElement.lang, lang);
    assert.equal(
      JSON.parse(
        d.querySelector('script[type="application/ld+json"]').textContent,
      ).inLanguage,
      lang,
    );
    for (const [locale, href] of Object.entries({
      ...versions,
      "x-default": versions.en,
    })) {
      assert.equal(
        d.querySelector('link[rel="alternate"][hreflang="' + locale + '"]')
          ?.href,
        href,
      );
    }
    assert(
      atom.includes(url) &&
        index.includes(url) &&
        [...blog.links].some((a) => a.href === url),
      url,
    );
  }
  for (const path of studio) {
    const url = site + path;
    const d = html(await product(path), url);
    canonical(d, url);
    assert(
      index.includes(url) && [...catalog.links].some((a) => a.href === url),
      url,
    );
    if (
      path === "templates/ai-usage/" ||
      path === "templates/customer-portal/"
    ) {
      const [id, article, section] =
        path === "templates/ai-usage/"
          ? [
              "langfuse",
              "react-token-cost",
              "reconcile-a-workspace-with-langfuse",
            ]
          : [
              "clerk",
              "tenant-safe-react-dashboard",
              "test-a-clerk-organization-switch",
            ];
      const target = url + "#" + id;
      const example =
        "https://github.com/NexusFox88/nextjs-ai-usage-dashboard#" + section;
      const guide = site + "learn/" + article + "/";
      const story = html(await product("learn/" + article + "/"), guide);
      assert(
        index.includes(target) &&
          [...story.links].some((a) => a.href === target),
        "Missing integration link from the guide or llms.txt for " + target,
      );
      assert(
        d.querySelector("#" + id + ' a[href="' + example + '"]'),
        "Missing Next.js test link in prerendered " + target,
      );
      const video = path === "templates/ai-usage/" ? "usage.mp4" : "revoke.mp4";
      assert(
        d.querySelector('#workshop a[href="' + site + video + '"]'),
        "Missing workshop video for " + path,
      );
      assert(
        d.querySelector("#workshop code")?.textContent.includes("npm "),
        "Missing test instructions for " + path,
      );
    }
    if (path.startsWith("templates/"))
      assert(
        d.querySelector(".fs-report") &&
          d.querySelector('a[href="project.tar.gz"]'),
        url,
      );
    else {
      assert(atom.includes(url) && d.querySelector("article pre code"), url);
      assert(
        [...blog.links].some((a) => a.href === url) &&
          d.querySelector("article figure"),
        url,
      );
    }
  }
  const hashes = JSON.parse(await product("r/checksums.json"));
  const digest = (text) => createHash("sha256").update(text).digest("hex");
  for (const id of names) {
    const url = components + id + "/";
    assert(
      [...catalog.links].some((a) => a.href === url) && index.includes(url),
      url,
    );
    const doc = html(await product("components/" + id + "/"), url);
    canonical(doc, url);
    const payload = await product("r/" + id + ".json");
    assert.equal(digest(payload), hashes[id + ".json"]);
    const item = JSON.parse(payload);
    assert.equal(item.name, id);
    assert(
      doc.body.textContent.includes(
        "npx shadcn@4.24.1 add " + site + "r/" + id + ".json",
      ),
    );
    for (const file of item.files) {
      const path = id + "/" + file.path.split("/").pop();
      assert.equal(digest(file.content), hashes[path]);
      assert.equal(
        doc.querySelector('[data-source="' + file.path + '"]').textContent,
        file.content,
      );
      if (!live) assert.equal(await product("r/" + path), file.content);
    }
  }
  if (!live)
    for (const [path, hash] of Object.entries(hashes))
      assert.equal(digest(await product("r/" + path)), hash, path);
  const sources = await readFile("docs/site/llms.txt", "utf8");
  for (const line of sources.split("\n").filter((l) => l.startsWith("- ["))) {
    assert(
      line.includes("https://github.com/NexusFox88/FlashBoard/blob/main/") &&
        index.includes(line),
      "Missing source mapping: " + line,
    );
  }
  assert.equal(
    sources.split("\n").filter((l) => l.startsWith("- [")).length,
    routes.length,
  );
  const item = JSON.parse(await product("r/task-analytics.json"));
  assert.equal(item.type, "registry:block");
  assert.deepEqual(item.dependencies, ["@flash_board/react@" + version]);
  assert.equal(item.files.length, 2);
  for (const file of ["task-summary.ts", "task-analytics.tsx"]) {
    assert.equal(
      item.files.find((f) => f.path === "components/" + file)?.content,
      await readFile("examples/task-analytics/" + file, "utf8"),
    );
  }
  const chart = JSON.parse(await product("r/result-switch.json"));
  assert.equal(chart.type, "registry:component");
  assert.deepEqual(chart.dependencies, ["echarts@6.0.0"]);
  assert.equal(chart.files.length, 2);
  for (const name of ["result-switch.tsx", "result-view.tsx"]) {
    assert.equal(
      chart.files.find((f) => f.path === "components/" + name)?.content,
      await readFile("examples/next-postgres/app/" + name, "utf8"),
    );
  }
  const feed = new JSDOM(await product("cases.atom"), {
    contentType: "text/xml",
  }).window.document;
  assert.equal(
    feed.documentElement.namespaceURI,
    "http://www.w3.org/2005/Atom",
  );
  const entries = [...feed.querySelectorAll("entry")];
  assert.deepEqual(
    entries.map((entry) => entry.querySelector("id").textContent),
    expected.slice(12),
  );
  for (const [i, entry] of entries.entries()) {
    assert.equal(
      entry.querySelector("link").getAttribute("href"),
      expected[12 + i],
    );
    const content = html(entry.querySelector("content").textContent, site);
    assert(
      content.body.textContent.includes(
        i ? "OPERATIONS_GAP" : "REVIEW_SUITE_CHANGED",
      ),
    );
    assert(
      content.body.textContent.includes(
        i ? "operationId" : "--test-reporter=junit",
      ),
    );
    assert(!content.querySelector("script, video, button, iframe"));
    assert(
      [...content.links].every((a) =>
        a.getAttribute("href").startsWith("https://"),
      ),
    );
    assert(
      [...content.links].some((a) => a.href === site + "refund-test.tar.gz"),
    );
  }
  const titles = new Set();
  const guideReferences = new Set();
  for (const url of expected) {
    const d = html(await product(url.slice(site.length)), url);
    canonical(d, url);
    assert.equal(
      d.querySelector('link[rel=alternate][type="application/atom+xml"]')?.href,
      site + "cases.atom",
    );
    assert.doesNotMatch(d.body.textContent, /\bdeveloper[ -]+preview\b/i);
    assert.equal(
      d.querySelector('footer a[href*="/releases/tag/"]')?.href,
      releaseUrl,
    );
    assert.equal(d.querySelectorAll("h1").length, 1);
    assert(d.querySelector("main").textContent.trim().length > 420);
    assert(d.title.includes("FlashBoard") && !titles.has(d.title));
    titles.add(d.title);
    assert.equal(d.querySelector('meta[property="og:url"]').content, url);
    assert(d.querySelector('meta[name="description"]').content.length > 70);
    const entity = JSON.parse(
      d.querySelector('script[type="application/ld+json"]').textContent,
    );
    assert.equal(entity.url, url);
    assert.equal(
      d.querySelector('meta[property="og:site_name"]')?.content,
      "FlashBoard",
    );
    if (url !== site) {
      assert.equal(entity.about["@id"], site + "#app");
      assert.equal(entity.about.url, site);
      assert.equal(entity.about.name, "FlashBoard");
    }
    assert.equal(
      entity["@type"],
      url === site ? "SoftwareApplication" : "TechArticle",
    );
    if (url === site) {
      for (const sub of [...expected.slice(1), components])
        assert(
          [...d.links].some((x) => x.href === sub) && index.includes(sub),
          sub,
        );
      assert(d.querySelector("main").textContent.includes("npx skills add"));
    }
    if (url === site) {
      assert.equal(entity.identifier, "NexusFox88/FlashBoard");
      assert.equal(entity["@id"], site + "#app");
      assert.equal(entity.softwareHelp, docs);
      assert.equal(entity.downloadUrl, releaseUrl);
      assert(
        entity.sameAs.includes("https://github.com/NexusFox88/FlashBoard"),
      );
      assert.equal(entity.hasPart.length, 4);
      for (const pkg of ["client", "react", "cli", "schema"]) {
        assert(
          entity.hasPart.some(
            (part) =>
              part.name === "@flash_board/" + pkg &&
              part.url === "https://www.npmjs.com/package/" + part.name &&
              part.codeRepository ===
                "https://github.com/NexusFox88/FlashBoard/tree/main/packages/" +
                  pkg,
          ),
        );
      }
      for (const route of ["agent-embedding", "query-analytics"]) {
        assert(index.includes(docs + route));
        assert([...d.links].some((a) => a.href === docs + route));
      }
      assert(entity.sameAs.includes(docs) && entity.sameAs.includes(skill));
    } else if (url === site + "embedded-analytics-mcp/") {
      assert.equal(
        d.querySelector("#connect code")?.textContent,
        "npm install @flash_board/cli@" + cliVersion,
      );
      assert(
        d.querySelector("#connect")?.textContent.includes("flashboard_health"),
      );
      assert.equal(d.querySelectorAll("#skills details").length, 4);
      assert(
        [...d.links].some((a) => a.href.endsWith("/blob/main/server.json")),
      );
    } else if (url === site + "open-source-embedded-analytics/") {
      assert.equal(d.querySelectorAll("#comparison tbody tr").length, 3);
      for (const domain of ["www.metabase.com", "superset.apache.org"])
        assert([...d.links].some((a) => a.hostname === domain));
    } else if (expected.slice(12).includes(url)) {
      assert.equal(
        entity.relatedLink,
        "https://github.com/NexusFox88/FlashBoard/tree/main/examples/metric-review",
      );
      assert.equal(
        d.querySelector("#run a[download]")?.href,
        site + "refund-test.tar.gz",
      );
      assert(d.querySelector("#run pre").textContent.includes("0.8.1-native"));
      assert(
        d.querySelector(url === expected[12] ? "#verification" : "#resume"),
      );
    } else if (expected.slice(8, 11).includes(url)) {
      assert.equal(
        entity.relatedLink,
        "https://github.com/NexusFox88/FlashBoard/tree/main/examples/supabase",
      );
      assert.equal(
        d.querySelector("#run a[download]")?.href,
        site + "supabase.tar.gz",
      );
      assert([...d.links].some((a) => a.href === entity.relatedLink));
      assert(d.querySelector("main").textContent.includes("npm test"));
      assert.equal(d.querySelector("main iframe")?.src, site + "sales-demo/");
    } else if (expected.slice(6, 8).includes(url)) {
      assert.equal(
        entity.relatedLink,
        "https://github.com/NexusFox88/FlashBoard/tree/main/examples/next-postgres",
      );
      assert([...d.links].some((a) => a.href === entity.relatedLink));
      assert.equal(
        d.querySelector("#run a[download]")?.href,
        site + "next-postgres.tar.gz",
      );
      assert.equal(entity.citation, site + "next-postgres.json");
      assert.equal(
        d.querySelector("#install-chart a")?.href,
        site + "r/result-switch.json",
      );
      assert(
        d
          .querySelector("#install-chart code")
          .textContent.includes(site + "r/result-switch.json"),
      );
      const receipt = JSON.parse(await product("next-postgres.json"));
      assert.deepEqual(
        receipt.map((r) => r.width),
        [1440, 390],
      );
      for (const r of receipt) {
        assert.equal(r.iframeRevoked, 403);
        assert.equal(r.rendererSwitch, 0);
        assert.equal(r.postgresFilter, 1);
        assert.deepEqual(
          [r.postgresInitial, r.postgresToggle, r.postgresAccount],
          [1, 0, 1],
        );
        assert.equal(r.browserSecretMatches, 0);
        assert.equal(r.hiddenMetric, 403);
      }
      assert(d.querySelector("main").textContent.includes("npm test"));
      assert(d.querySelector(".receipt").textContent.includes("$4,000"));
    } else if (url === expected[4]) {
      assert.equal(
        entity.relatedLink,
        "https://github.com/NexusFox88/FlashBoard/tree/main/examples/build-vs-embed",
      );
      assert([...d.links].some((a) => a.href === entity.relatedLink));
      assert.equal(
        d.querySelector("#run a[download]")?.href,
        site + "build-vs-embed.tar.gz",
      );
      const result = JSON.parse(await product("build-vs-embed.json"));
      const table = d.querySelector("#results table");
      for (const entry of result.calls)
        assert(table.textContent.includes(entry.seconds + " s"));
      for (const arm of ["direct", "flashboard"])
        assert(table.textContent.includes(String(result.lines[arm].gross)));
      assert.equal(result.runs.length, 6);
      assert(result.runs.every((x) => !x.failed && x.passed.length === 11));
    } else if (url === expected[3]) {
      assert.equal(
        entity.relatedLink,
        "https://github.com/NexusFox88/FlashBoard" +
          "/tree/main/examples/reviewed-metrics",
      );
      assert([...d.links].some((a) => a.href === entity.relatedLink));
      assert.equal(
        d.querySelector("#run a[download]")?.href,
        site + "reviewed-metrics.tar.gz",
      );
      assert.equal(d.querySelectorAll(".case-data tbody tr").length, 4);
      for (const text of [
        "$4,000",
        "$3,700",
        "PROJECT_CHANGED",
        "REMOTE_CHANGED",
        "dashboard.executive",
        "dashboard.customer",
        "npm run codex",
      ])
        assert(d.querySelector("main").textContent.includes(text), text);
      assert(d.querySelector("#metric-review .patch"));
    } else if (expected.slice(1, 3).includes(url)) {
      assert.equal(
        d.querySelector("#order-sample")?.dataset.mode,
        url === expected[1] ? "tenant" : "chart",
      );
      assert(
        d.querySelector('a[download][href$=".tar.gz"]')?.href ===
          site + "embedded-orders.tar.gz",
      );
      assert(d.querySelector("main").textContent.includes("$2,600"));
      assert(
        [...d.links].some(
          (a) =>
            a.href === entity.relatedLink &&
            a.href.endsWith("/examples/embedded-orders"),
        ),
      );
      assert(d.querySelectorAll("pre code").length >= 3);
      for (const id of [
        "run",
        "verify",
        "example",
        url === expected[1] ? "policy" : "chart",
      ])
        assert(d.getElementById(id)?.querySelector("h2"), id);
      assert.equal(d.querySelectorAll(".case-data tbody tr").length, 3);
      assert(
        [...d.links].some((a) => a.href === expected[3]),
        "missing Git guide",
      );
    }
    if (expected.slice(1, 5).includes(url) || url === expected[12]) {
      const film =
        url === expected[12]
          ? "revenue-guard"
          : url === expected[4]
            ? "build-vs-embed"
            : url === expected[3]
              ? "metric-review"
              : url === expected[1]
                ? "revoke"
                : "one-chart";
      const video = d.querySelector("#watch video");
      assert.equal(video.poster, site + film + ".jpg");
      assert.equal(entity.video.thumbnailUrl, video.poster);
      assert.equal(entity.video.contentUrl, site + film + ".mp4");
      assert.equal(entity.video["@type"], "VideoObject");
      assert.equal(
        entity.video.duration,
        url === expected[12]
          ? "PT60S"
          : url === expected[4]
            ? "PT36S"
            : url === expected[3]
              ? "PT30S"
              : "PT18S",
      );
      assert.match(
        entity.video.uploadDate,
        /T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/,
      );
      assert(Number.isFinite(Date.parse(entity.video.uploadDate)));
      assert.deepEqual(
        [...video.querySelectorAll("source")].map((s) => s.src),
        [entity.video.contentUrl, site + film + ".webm"],
      );
      assert.equal(
        video.querySelector('track[kind="captions"]').src,
        site + film + ".vtt",
      );
      assert.match(await product(film + ".vtt"), /^WEBVTT/);
    }
    if (url !== site) {
      for (const a of d.querySelectorAll("main a[href]")) {
        if (a.href.startsWith(docs)) guideReferences.add(a.href.split("#")[0]);
      }
    }
    for (const a of d.links) {
      if (a.origin === new URL(site).origin)
        assert(
          [
            ...all,
            site + "sample.html",
            site + "cases.atom",
            site + "revenue-guard.mp4",
            site + "templates/ai-usage/",
            site + "templates/customer-portal/",
            site + "supabase.tar.gz",
            site + "sales-demo/",
            site + "r/result-switch.json",
            site + "next-postgres.tar.gz",
            site + "next-postgres.json",
            site + "refund-test.tar.gz",
            site + "embedded-orders.tar.gz",
            site + "reviewed-metrics.tar.gz",
            site + "build-vs-embed.tar.gz",
            site + "build-vs-embed.json",
          ].includes(a.href.split("#")[0]),
          a.href,
        );
      if (a.hostname.endsWith(".mintlify.app")) assert(a.href.startsWith(docs));
    }
    report.pages.push(url);
  }
  for (const slug of [
    ...embedPages,
    "query-analytics",
    "agent-embedding",
    "analytics-tests",
    "api",
    "cli-workflow",
    "explanations",
    "first-dashboard",
    "quickstart",
    "registry-publishing",
    "skill-recovery",
    "sql",
  ])
    assert(
      guideReferences.has(docs + slug),
      "Missing guide link to " + docs + slug,
    );
  assert.match(
    html(await product("sample.html"), site).querySelector(
      'meta[name="robots"]',
    ).content,
    /noindex/,
  );
  assert.equal(
    (await product("google332de64c5e9e0720.html")).trim(),
    "google-site-verification: google332de64c5e9e0720.html",
  );
});
if (!live) {
  await check("first-run commands and agent brief", async () => {
    const home = html(await product(""), site);
    const start = home.querySelector("#start");
    const skillSteps = start.querySelector('[data-method="skill"]');
    const install = skillSteps.querySelector("code").textContent;
    const brief = skillSteps.querySelector("p").textContent;
    const cliSteps = start.querySelector('[data-method="cli"]');
    const cliInstall = cliSteps.querySelector("code").textContent;
    const cliGuide = await readFile("docs/CLI_WORKFLOW.md", "utf8");
    assert.equal(cliInstall, `npm install @flash_board/cli@${cliVersion}`);
    assert(cliGuide.includes(cliInstall));
    assert(cliGuide.includes("> " + cliSteps.querySelector("p").textContent));
    assert.equal(
      cliSteps.querySelector('a[href$="/cli-workflow"]').href,
      docs + "cli-workflow",
    );
    assert(skillSteps.textContent.includes("npx skills list"));
    const sample = start.querySelector("details code").textContent;
    assert.equal(
      install,
      "npx skills add NexusFox88/FlashBoard --skill flashboard",
    );
    assert.equal(
      sample,
      `npx --yes @flash_board/cli@${cliVersion} demo analytics-demo\ncd analytics-demo/host\nnpm start`,
    );
    assert(brief.startsWith("Use the FlashBoard skill."));
    for (const file of [
      "README.md",
      "docs/site/index.mdx",
      "docs/QUICKSTART.md",
    ]) {
      const text = await readFile(file, "utf8");
      assert(text.includes(install), file + " has a different Skill installer");
      assert(
        text.includes("npx skills list"),
        file + " is missing the installation check",
      );
      assert(
        text.includes("cli-workflow") || text.includes("CLI_WORKFLOW.md"),
        file + " is missing the CLI route",
      );
      assert(
        text.includes("> " + brief),
        file + " has a different agent brief",
      );
      if (file !== "docs/QUICKSTART.md")
        assert(text.includes(sample), file + " has a different local example");
    }
    const skill = await readFile("skills/flashboard/SKILL.md", "utf8");
    assert(
      skill.includes(sample),
      "Skill sample differs from the local tutorial",
    );
  });
  await check("case entrances", async () => {
    for (const file of [
      "README.md",
      "docs/site/index.mdx",
      "skills/flashboard/SKILL.md",
    ]) {
      const text = await readFile(file, "utf8");
      if (!file.endsWith("SKILL.md"))
        assert(text.includes(site + "analytics-as-code/"), file);
      for (const slug of ["multi-tenant-analytics", "react-embedded-analytics"])
        assert(text.includes(site + slug + "/"), file);
    }
    const registry = JSON.parse(await readFile("server.json", "utf8"));
    assert.equal(registry.version, version);
    assert.equal(registry.packages[0].version, version);
    assert.equal(registry.packages[0].packageArguments[0].value, "mcp");
    assert.equal(registry.packages[0].transport.type, "stdio");
    assert(
      registry.packages[0].environmentVariables.some(
        (v) => v.name === "FLASHBOARD_TOKEN" && v.isSecret && v.isRequired,
      ),
    );
    for (const [name, target] of Object.entries({
      cli: site + "embedded-analytics-mcp/",
      client: site + "headless-embedded-analytics/",
      schema: site + "analytics-as-code/",
      react: site + "react-embedded-analytics/",
    })) {
      const pkg = JSON.parse(
        await readFile("packages/" + name + "/package.json", "utf8"),
      );
      assert.equal(pkg.homepage, target);
      assert(
        pkg.keywords.includes("embedded-analytics") &&
          pkg.description.length > 40,
      );
      if (name === "cli") {
        assert.equal(pkg.mcpName, registry.name);
        assert.equal(registry.packages[0].identifier, pkg.name);
      }
    }
  });
  await check("legacy link", () => {
    const old = ["flashboard", "mintlify", "site"].join(".");
    const listed = execFileSync("git", ["ls-files", "-z"])
      .toString()
      .split("\0")
      .filter((f) => /\.(mdx?|tsx?|json|mjs|html|ya?ml)$/.test(f));
    return Promise.all(
      listed.map(async (f) =>
        assert(!(await readFile(f, "utf8")).includes(old), f),
      ),
    );
  });
} else {
  await check("root discovery", async () => {
    const root = new URL("/", site).href;
    const robots = await remote(root + "robots.txt");
    const map = site + "sitemap.xml";
    assert(robots.split(/\r?\n/).includes("Sitemap: " + map));
    assert(!/^Disallow:\s*\//im.test(robots));
    const d = html(await remote(root), root);
    canonical(d, root);
    const links = new Set([...d.links].map((a) => a.href));
    for (const url of report.pages)
      assert(links.has(url), "missing root link " + url);
    report.external.rootSitemap = map;
  });
  await check("documentation", async () => {
    const urls = locs(await remote(docs + "sitemap.xml"));
    const index = await remote(docs + "llms.txt");
    assert(
      (await remote(docs + "robots.txt")).includes(
        "Sitemap: " + docs + "sitemap.xml",
      ),
    );
    assert(
      urls.length >= 30 &&
        urls.every((url) => url === docs.slice(0, -1) || url.startsWith(docs)),
    );
    for (const route of ["agent-embedding", "query-analytics"]) {
      // Mintlify marks .md copies noindex. Exercise content negotiation on the
      // same canonical URL as the HTML check and keep its robots assertion.
      const doc = await remote(docs + route, "text/markdown");
      const src =
        "https://github.com/NexusFox88/FlashBoard/blob/main/docs/" +
        route.replace("-", "_").toUpperCase() +
        ".md";
      assert(
        doc.includes(src) && index.includes(src),
        "Missing direct Markdown source: " + route,
      );
      assert(
        doc.includes(
          route === "agent-embedding" ? "403" : "pg_stat_statements",
        ),
        "Missing example: " + route,
      );
    }
    const sitemap = new Set(urls.map((u) => new URL(u).href));
    for (const slug of routes) {
      const url = docs + (slug === "index" ? "" : slug);
      assert(sitemap.has(url), "Missing from sitemap: " + url);
      assert(
        index.includes(docs + slug + ".md"),
        "Missing from llms.txt: " + url,
      );
    }
    for (const path of [
      "",
      "quickstart",
      "embedding",
      "agents",
      "react-embedding",
      ...embedPages,
      "agent-embedding",
      "query-analytics",
      "releases",
      "mcp-integration",
      "data-sources",
      "downloads",
      "readiness",
    ]) {
      const url = docs + path;
      const d = html(await remote(url), url);
      canonical(d, url);
      assert.doesNotMatch(d.body.textContent, /\bdeveloper[ -]+preview\b/i);
      if (!path) {
        assert(
          [...d.links].some((a) => a.href === releaseUrl),
          "missing current release on docs home",
        );
        assert.equal(
          d.querySelector('meta[name="google-site-verification"]')?.content,
          docsConfig.seo.metatags["google-site-verification"],
        );
      }
      report.documents.push(url);
    }
  });
  await check("repository", async () => {
    const r = JSON.parse(
      await remote("https://api.github.com/repos/NexusFox88/FlashBoard"),
    );
    assert.equal(r.homepage, site);
    assert(
      ["embedded-analytics", "agent-skills", "mcp"].every((topic) =>
        r.topics.includes(topic),
      ),
    );
    report.external.stars = r.stargazers_count;
    const latest = JSON.parse(
      await remote(
        "https://api.github.com/repos/NexusFox88/FlashBoard/releases/latest",
      ),
    );
    report.external.latestRelease = latest.html_url;
    assert.equal(latest.html_url, releaseUrl);
    assert.equal(latest.prerelease, false);
    assert(
      latest.assets.some((asset) => asset.name === "release-evidence.json"),
    );
  });
  const specialists = Object.keys(
    JSON.parse(await readFile("tests/agent-routing/prompts.json", "utf8")),
  ).filter((name) => name !== "none");
  report.external.specialists = {};
  for (const name of ["flashboard", ...specialists]) {
    const primary = name === "flashboard";
    const evidence = primary
      ? report.external
      : (report.external.specialists[name] = {});
    await check(primary ? "Skills.sh" : "Skills.sh " + name, async () => {
      assert.match(name, /^flashboard(?:-[a-z-]+)?$/);
      const id = "nexusfox88/flashboard/" + name;
      const skill = "https://www.skills.sh/" + id;
      const d = html(await remote(skill), skill);
      const statuses = Object.fromEntries(
        [...d.querySelectorAll('a[href*="/security/"]')].map((a) => [
          a.href.split("/").pop(),
          a.textContent.trim().match(/(Pass|Fail|Warn|Pending)$/i)?.[1] ??
            "unknown",
        ]),
      );
      const audit = html(await remote(skill + "/security/snyk"), skill);
      audit.querySelectorAll("script,style").forEach((el) => el.remove());
      evidence.audits = statuses;
      evidence.snykDate =
        audit.body.textContent.match(
          /Audited by\s*Snyk\s*on\s*([a-z]+ \d+, \d{4})/i,
        )?.[1] ?? null;
      evidence.snykFindings = [
        ...new Set(audit.body.textContent.match(/\bW\d{3}\b/g) ?? []),
      ];
      d.querySelectorAll("script,style").forEach((el) => el.remove());
      if (primary)
        evidence.listingHasConfigStatus =
          d.body.textContent.includes("config-status");
      const [commit, changedAt] = execFileSync(
        "git",
        ["log", "-1", "--format=%H %cI", "--", "skills/" + name],
        { encoding: "utf8" },
      )
        .trim()
        .split(" ");
      evidence.skillRevision = { commit, changedAt };

      const data = JSON.parse(
        await remote("https://www.skills.sh/api/v1/skills/audit/" + id),
      );
      assert.equal(data.id, id);
      const snyk = data.audits.find((a) => a.slug === "snyk");
      evidence.snyk = {
        status: snyk?.status,
        auditedAt: snyk?.auditedAt,
        riskLevel: snyk?.riskLevel,
        predatesSkill: Date.parse(snyk?.auditedAt) < Date.parse(changedAt),
      };
      verifyAudit(statuses, snyk, changedAt);
    });
  }
}
await mkdir(".test-runtime", { recursive: true });
const result = JSON.stringify(report, null, 2);
await writeFile(".test-runtime/discovery.json", result + "\n");
console.log(result);
if (report.failures.length) process.exitCode = 1;
