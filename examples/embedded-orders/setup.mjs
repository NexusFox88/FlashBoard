import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

// Use only the public 0.4.0-native multi-platform image, including on repeat runs.
const image =
  "ghcr.io/nexusfox88/flashboard@sha256:8dbbe610b9aad6b7dfad42f08015da211d2470559b40aca9e78584ca2224fa59";
if (existsSync(".demo/host/.env")) {
  execFileSync("docker", ["compose", "up", "-d", "--wait"], {
    cwd: ".demo/service",
    stdio: "inherit",
  });
} else {
  execFileSync(
    process.execPath,
    ["node_modules/@flash_board/cli/dist/index.js", "demo", ".demo"],
    {
      env: { ...process.env, FLASHBOARD_DEMO_IMAGE: image },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
}
console.log("SQLite orders and FlashBoard are ready. Run npm start.");
