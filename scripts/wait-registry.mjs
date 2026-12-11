import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import { releasePackages } from "./release-manifest.mjs";
const { version } = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
const pending = new Set(releasePackages.map((name) => `@flash_board/${name}`));
const deadline = Date.now() + 15 * 60 * 1000;
while (pending.size && Date.now() < deadline) {
  for (const name of [...pending]) {
    if (Date.now() >= deadline) break;
    let response;
    try {
      response = await fetch(
        `https://registry.npmjs.org/${name.replace("/", "%2f")}`,
        {
          headers: { Accept: "application/json", "Cache-Control": "no-cache" },
          signal: AbortSignal.timeout(
            Math.max(1, Math.min(15000, deadline - Date.now())),
          ),
        },
      );
    } catch {
      continue;
    }
    if (
      response.status === 404 ||
      response.status === 429 ||
      response.status >= 500
    ) {
      await response.body?.cancel();
      continue;
    }
    if (!response.ok)
      throw new Error(
        `Public registry returned ${response.status} for ${name}`,
      );
    const metadata = await response.json();
    const published = metadata.versions?.[version];
    if (!published) continue;
    if (
      published.name !== name ||
      published.version !== version ||
      !published.dist?.integrity
    )
      throw new Error(`Unexpected public package metadata for ${name}`);
    // Metadata can become visible before its tarball is available on every CDN edge.
    const artifact = new URL(published.dist.tarball);
    if (
      artifact.protocol !== "https:" ||
      artifact.hostname !== "registry.npmjs.org"
    )
      throw new Error(`Unexpected artifact origin for ${name}`);
    let archive;
    try {
      archive = await fetch(artifact, {
        headers: { "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(
          Math.max(1, Math.min(15000, deadline - Date.now())),
        ),
      });
    } catch {
      continue;
    }
    if (!archive.ok) {
      await archive.body?.cancel();
      continue;
    }
    const bytes = Buffer.from(await archive.arrayBuffer());
    const actual =
      "sha512-" + createHash("sha512").update(bytes).digest("base64");
    if (actual !== published.dist.integrity)
      throw new Error(`Public artifact integrity mismatch for ${name}`);
    pending.delete(name);
    console.log(JSON.stringify({ publiclyAvailable: name, version }));
  }
  if (pending.size) {
    console.log(JSON.stringify({ waitingForRegistry: [...pending], version }));
    await setTimeout(Math.min(15000, Math.max(0, deadline - Date.now())));
  }
}
if (pending.size)
  throw new Error(
    "Published packages are not publicly available after 15 minutes; inspect npm publication/scanning status before retrying. Do not republish this version.",
  );
