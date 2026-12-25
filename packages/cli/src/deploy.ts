import { cp, mkdir, writeFile, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { ApiError } from "@flash_board/client";

export async function initDeployment(target: string) {
  const directory = resolve(target);
  try {
    await mkdir(directory, { mode: 0o700 });
  } catch {
    throw new ApiError(
      0,
      "TARGET_EXISTS",
      "Use a new directory inside an existing parent; existing configuration is never overwritten.",
    );
  }
  try {
    await cp(new URL("../deployment/", import.meta.url), directory, {
      recursive: true,
    });
    await writeFile(
      resolve(directory, ".env"),
      `ADMIN_TOKEN=${randomBytes(32).toString("hex")}\nTOKEN_SECRET=${randomBytes(32).toString("hex")}\nCONNECTION_KEY=${randomBytes(32).toString("base64")}\nPUBLIC_APP_URL=http://localhost:4170\nFLASHBOARD_PORT=4170\n# Set EMBED_PARENT_ORIGINS before public deployment.\n`,
      { flag: "wx", mode: 0o600 },
    );
    await writeFile(resolve(directory, ".gitignore"), ".env\n", { flag: "wx" });
  } catch {
    await rm(directory, { recursive: true, force: true });
    throw new ApiError(
      0,
      "DEPLOY_INIT_FAILED",
      "Could not create deployment files. No container was started.",
    );
  }
  return {
    directory,
    compose: "compose.yaml",
    configuration: ".env",
    guide: "README.md",
    started: false,
    next: [
      "Review README.md and configure HTTPS/origins for remote use",
      "Run docker compose up -d from the generated directory",
      "Provide the API URL and admin token to your agent through its environment, then run flashboard doctor",
    ],
  };
}
