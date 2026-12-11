import { cp, appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { initHost } from "./init.js";
export async function initOidcHost(target: string) {
  const result = await initHost(target);
  await cp(new URL("../oidc/", import.meta.url), resolve(target), {
    recursive: true,
  });
  await appendFile(
    resolve(target, ".env.example"),
    "\nOIDC_ISSUER=https://your-provider.example\nOIDC_CLIENT_ID=replace-with-client-id\nOIDC_CLIENT_SECRET=replace-with-private-client-secret\n",
  );
  await appendFile(resolve(target, ".gitignore"), "permissions.json\n");
  return {
    ...result,
    integrations: {
      oidc: {
        entry: "server.mjs",
        permissions: "permissions.json",
        callback: "/callback",
        guide: "README.md",
      },
    },
    next: [
      "Follow README.md to register your OIDC application, configure private .env and map verified subjects to tenants",
      "Run npm install, then npm start",
    ],
  };
}
