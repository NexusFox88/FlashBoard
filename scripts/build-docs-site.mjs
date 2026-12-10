import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { resolve, dirname, relative } from "node:path";
const root = resolve(".");
const out = resolve("docs/site");
const pages = {
  quickstart: ["docs/QUICKSTART.md", "Quickstart"],
  agents: ["skills/flashboard/SKILL.md", "Connect your agent"],
  installation: ["docs/REGISTRY_INSTALL.md", "Install the service"],
  connectors: ["docs/CONNECTORS.md", "Connect your data"],
  dashboards: ["docs/USER_GUIDE.md", "Build and embed"],
  deployment: ["docs/DEPLOYMENT.md", "Deployment"],
  troubleshooting: ["docs/TROUBLESHOOTING.md", "Troubleshooting"],
  readiness: ["docs/PRODUCT_READINESS.md", "Preview limitations"],
  cli: ["docs/AGENT.md", "Agent and CLI reference"],
  api: ["docs/CONTRACT.md", "API contract"],
  architecture: ["docs/ARCHITECTURE.md", "Architecture"],
  "skill-service": [
    "skills/flashboard/references/service.md",
    "Skill service setup",
  ],
  "skill-workflow": [
    "skills/flashboard/references/workflow.md",
    "Skill authoring workflow",
  ],
};
await mkdir(out, { recursive: true });
const routes = new Map(
  Object.entries(pages).map(([route, [file]]) => [resolve(file), route]),
);
for (const [route, [file, title]] of Object.entries(pages)) {
  let text = await readFile(file, "utf8");
  text = text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^# .*\n/, "");
  text = text.replace(/\]\(([^)]+)\)/g, (match, target) => {
    if (/^(?:[a-z]+:|#)/i.test(target)) return match;
    const [path, hash] = target.split("#");
    const absolute = resolve(dirname(resolve(file)), path);
    const dest = routes.get(absolute);
    return `](${dest ? "/" + dest : "https://github.com/NexusFox88/FlashBoard/blob/main/" + relative(root, absolute)}${hash ? "#" + hash : ""})`;
  });
  let fenced = false;
  text = text
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced;
        return line;
      }
      if (fenced) return line;
      return line
        .split(/(`+[^`]*`+)/g)
        .map((part, i) =>
          i % 2
            ? part
            : part
                .replace(/</g, "&lt;")
                .replace(/{/g, "&#123;")
                .replace(/}/g, "&#125;"),
        )
        .join("");
    })
    .join("\n");
  await writeFile(
    resolve(out, route + ".mdx"),
    `---\ntitle: ${JSON.stringify(title)}\n---\n\n${text}`,
  );
}
await mkdir(resolve(out, "images"), { recursive: true });
await copyFile(
  "docs/brand/logo-transparent.svg",
  resolve(out, "images/logo.svg"),
);
await copyFile(
  "apps/playground/public/favicon.svg",
  resolve(out, "images/favicon.svg"),
);
await copyFile(
  "docs/dashboard-demo.gif",
  resolve(out, "images/dashboard-demo.gif"),
);
console.log(
  `Generated ${Object.keys(pages).length} documentation pages from canonical source files.`,
);
