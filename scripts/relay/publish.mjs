import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
const version = process.env.VERSION;
if (
  version !==
  JSON.parse(readFileSync("scripts/relay/package-template.json")).version
)
  throw Error("Version mismatch");
for (const id of ["usage", "create-relay"]) {
  const file = resolve(
    process.argv[2],
    "flash_board-" + id + "-" + version + ".tgz",
  );
  const expected = "@flash_board/" + id;
  const pkg = JSON.parse(
    execFileSync("tar", ["-xOf", file, "package/package.json"]),
  );
  if (
    pkg.name !== expected ||
    pkg.version !== version ||
    pkg.private ||
    pkg.scripts ||
    pkg.dependencies
  )
    throw Error("Unexpected package");
  const digest =
    "sha512-" +
    createHash("sha512").update(readFileSync(file)).digest("base64");
  const url = "https://registry.npmjs.org/" + expected + "/" + version;
  const check = async () => {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (res.status === 404) return false;
    if (!res.ok) throw Error("Registry lookup failed " + res.status);
    if ((await res.json()).dist.integrity !== digest)
      throw Error("Published bytes differ. Bump the version.");
    return true;
  };
  if (await check()) {
    console.log(expected, version, "already verified");
    continue;
  }
  execFileSync(
    "npm",
    [
      "publish",
      file,
      "--registry=https://registry.npmjs.org",
      "--access=public",
      "--ignore-scripts",
      "--provenance",
    ],
    { stdio: "inherit" },
  );
}
