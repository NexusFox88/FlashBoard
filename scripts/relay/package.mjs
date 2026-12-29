import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { files } from "./files.mjs";
if (!process.argv[2]) throw Error("Specify a fresh output directory");
const root = resolve(process.argv[2]);
mkdirSync(root);
const copy = (from, to) => {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
};
const pkg = JSON.parse(readFileSync("scripts/relay/package-template.json"));
const source = "examples/relay";
for (const file of files) copy(source + "/" + file, root + "/app/" + file);
const creator = root + "/creator";
for (const file of files) {
  const name =
    file === "package-lock.json"
      ? "lock.json"
      : file === ".gitignore"
        ? "ignore.txt"
        : file;
  copy(source + "/" + file, creator + "/template/" + name);
}
copy("scripts/relay/create.mjs", creator + "/create.mjs");
copy("scripts/relay/package-template.json", creator + "/package.json");
copy("LICENSE", creator + "/LICENSE");
copy("scripts/relay/README.md", creator + "/README.md");
copy("scripts/relay/check.yml", root + "/app/.github/workflows/check.yml");
copy("scripts/relay/CHANGELOG.md", root + "/app/CHANGELOG.md");
copy("apps/showcase/public/relay/demo.mp4", root + "/app/media/relay.mp4");
copy("apps/showcase/public/relay/poster.jpg", root + "/app/media/relay.jpg");
for (const dir of [creator, root + "/app/usage"]) {
  const [pack] = JSON.parse(
    execFileSync(
      "npm",
      ["pack", "--ignore-scripts", "--json", "--pack-destination", root],
      { cwd: dir, encoding: "utf8" },
    ),
  );
  if (
    pack.version !== pkg.version ||
    !["@flash_board/usage", "@flash_board/create-relay"].includes(pack.name)
  )
    throw Error("Unexpected package");
  const members = pack.files.map((f) => f.path);
  if (
    dir === creator &&
    members.filter((x) => x.startsWith("template/")).length !== files.length
  )
    throw Error("Template incomplete: " + members.join(", "));
  console.log(pack.name, pack.version, pack.integrity);
}
