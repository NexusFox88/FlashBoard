import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  scenarioNames,
  scenarioContract,
} from "../packages/cli/dist/add-scenarios.js";
import { JSDOM } from "jsdom";
const site = "https://nexusfox88.github.io/FlashBoard/";
const root = "apps/showcase/dist/";
const text = (file) => readFile(root + file, "utf8");
const json = async (file) => JSON.parse(await text(file));
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const { registryVersion: cliVersion } = JSON.parse(
  await readFile("packages/cli/package.json", "utf8"),
);
const hash = createHash("sha256")
  .update(await readFile(root + "flashboard-add.tgz"))
  .digest("hex");
assert.equal(
  await text("flashboard-add.tgz.sha256"),
  hash + "  flashboard-add.tgz\n",
);
const index = await text("llms.txt"),
  guide = await text("llms-full.txt");
for (const file of [
  "installation.md",
  "troubleshooting.md",
  "examples.json",
  "capabilities.json",
  "integrations.json",
  "compatibility.json",
]) {
  const rel = "agent/" + file;
  assert(index.includes(site + rel), rel);
  assert(guide.includes(site + rel), rel);
  if (rel.endsWith(".json")) assert.equal((await json(rel)).version, version);
  else assert(guide.includes((await text(rel)).trim()), rel);
}
const { integrationKit, aiUsage, tenantStarter } = await json(
  "agent/compatibility.json",
);
assert.deepEqual(integrationKit.contracts, scenarioNames.map(scenarioContract));
for (const item of [aiUsage, tenantStarter]) {
  assert(item.archive.startsWith(site) && item.guide.startsWith(site));
  assert((await stat(root + item.archive.slice(site.length))).size > 0);
  const [path, anchor] = item.guide.slice(site.length).split("#");
  const dom = new JSDOM(await text(path + "index.html"), { url: item.guide });
  const doc = dom.window.document;
  assert(doc.getElementById(anchor), item.guide);
  if (item === aiUsage) {
    assert(doc.body.textContent.includes(item.install));
    assert(doc.body.textContent.includes(item.example));
    const hash = createHash("sha256")
      .update(await readFile(root + item.archive.slice(site.length)))
      .digest("hex");
    assert.equal(
      (await text(item.checksum.slice(site.length))).split(" ")[0],
      hash,
    );
  } else {
    assert(
      [...doc.links].some((a) => a.href === item.archive),
      item.archive,
    );
  }
  dom.window.close();
}
const skill = await readFile("skills/flashboard/SKILL.md", "utf8");
assert(skill.includes("@flash_board/cli@" + cliVersion));
const urls = new Set((await text("sitemap.txt")).trim().split("\n"));
const { resources } = await json("agent/examples.json");
assert.equal(new Set(resources.map((e) => e.url)).size, 22);
for (const entry of resources) {
  const u = new URL(entry.url);
  assert(urls.has(u.href) && u.href.startsWith(site), u.href);
  assert(
    index.includes(u.href) && guide.includes("\n" + u.href + "\n"),
    u.href,
  );
  const dom = new JSDOM(await text(u.href.slice(site.length) + "index.html"), {
    url: u.href,
  });
  const d = dom.window.document;
  assert.equal(d.querySelector('link[rel="canonical"]').href, u.href);
  assert.equal(d.querySelectorAll("main h1").length, 1, u.href);
  const data = JSON.parse(
    d.querySelector('script[type="application/ld+json"]').textContent,
  );
  assert.equal(data.mainEntityOfPage, u.href);
  const targets = [
    ...d.querySelectorAll("a[href],img[src],video[src],track[src]"),
  ]
    .flatMap((e) => [e.href || e.src, e.poster])
    .filter(Boolean);
  targets.push(d.querySelector('meta[property="og:image"]').content);
  for (const target of new Set(targets)) {
    const dest = new URL(target, u);
    if (dest.origin !== u.origin) continue;
    assert(dest.href.startsWith(site), dest.href);
    const rel = dest.pathname.slice(new URL(site).pathname.length);
    assert(
      (
        await stat(
          root + rel + (dest.pathname.endsWith("/") ? "index.html" : ""),
        )
      ).size > 0,
      rel,
    );
  }
  if (u.href === site + "media/") {
    assert.equal(d.querySelectorAll("video").length, 15);
    assert.equal(
      d.querySelectorAll('a[download][href$="-share.jpg"]').length,
      12,
    );
  }
  dom.window.close();
}
console.log(
  "Verified agent resources, canonical URLs, download checksum and local media.",
);
