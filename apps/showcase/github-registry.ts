import { writeFileSync } from "node:fs";
import { githubRegistry } from "./build-registry";
writeFileSync(
  "registry.json",
  JSON.stringify(githubRegistry(), null, 2) + "\n",
);
