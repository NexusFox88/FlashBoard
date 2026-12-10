import { cp, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { ApiError } from "@flash_board/client";
export async function initHost(target: string) {
  const directory = resolve(target);
  try {
    await mkdir(directory);
  } catch {
    throw new ApiError(
      0,
      "TARGET_EXISTS",
      "Target must be a new directory inside an existing parent. Existing files are never overwritten.",
    );
  }
  try {
    await cp(new URL("../templates/", import.meta.url), directory, {
      recursive: true,
    });
    await cp(
      new URL("../dist/authoring/", import.meta.url),
      resolve(directory, "authoring"),
      {
        recursive: true,
      },
    );
    await cp(
      new URL("../LICENSE", import.meta.url),
      resolve(directory, "LICENSE"),
    );
    await writeFile(resolve(directory, ".gitignore"), ".env\nnode_modules/\n");
  } catch {
    await rm(directory, { recursive: true, force: true });
    throw new ApiError(
      0,
      "INIT_FAILED",
      "Unable to create starter. Check installation and directory permissions.",
    );
  }
  return {
    directory,
    authoring: "authoring/README.md",
    integrations: {
      localStarter: {
        entry: "server.mjs",
        authentication: "none",
        listen: "loopback",
      },
      existingApplication: {
        backend: "authenticated-session.mjs",
        browser: "session.mjs",
        notifications: "embed-events.mjs",
        guide: "README.md#integrate-an-existing-authenticated-backend",
        requires: [
          "verified-login",
          "dashboard-permissions",
          "server-derived-row-policy",
        ],
      },
    },
    license: "LICENSE",
    next: [
      "Inspect the real catalog and adapt the JSON examples in authoring/; replace every REPLACE_* value",
      "Copy .env.example to .env",
      "Set your API URL, admin token, dashboard ID, iframe origin and row policy",
      "For a local fixed-policy preview, run npm start inside the generated directory",
      "For an existing app, read integrations.existingApplication.guide and wire its backend adapter to your verified identity and permissions",
    ],
    guide: "README.md",
  };
}
