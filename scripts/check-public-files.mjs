import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Check the index, including files added with git add -f. In CI this is the checkout.
export function isPrivatePath(name) {
  return (
    /^AGENTS\.md$/i.test(name) ||
    /^docs\/(?:status\.json|discovery\.md|mintlify\.md)$/i.test(name) ||
    /\.internal\.mdx?$/i.test(name) ||
    /(^|\/)(internal|private-notes)(\/|$)/i.test(name) ||
    /(^|\/)(goal|(?:.*[-_])?(?:plan|roadmap))\.mdx?$/i.test(name) ||
    /^docs\/acceptance\/(?![^/]+\.sql$)/i.test(name)
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const paths = execFileSync("git", ["ls-files", "-z"], {
    encoding: "utf8",
  }).split("\0");
  if (paths.some(isPrivatePath)) {
    console.error(
      "Internal files are staged or tracked. Keep private material outside the repository.",
    );
    process.exitCode = 1;
  }
}
