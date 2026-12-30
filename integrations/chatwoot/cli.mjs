#!/usr/bin/env node
import { createClient } from "@flash_board/client";
import { rename, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { issue, install, read, register, file } from "./setup.mjs";
import { service, pair } from "./service.mjs";
const env = process.env;
async function run(action) {
  switch (action) {
    case "demo": {
      const { demo } = await import("./demo/run.mjs");
      const stop = new AbortController();
      for (const signal of ["SIGTERM", "SIGINT"])
        process.once(signal, () => stop.abort());
      await demo(async ({ chat, email, password, links, newCode }) => {
        console.log(
          "Local demo only. Sign in at",
          chat + "/app/login",
          "as",
          email,
          "with password",
          password,
        );
        console.log(
          "Open these conversations, then select Order history:",
          ...links,
        );
        console.log(
          "Press Enter for a fresh one-time pairing code. Ctrl+C removes this demo.",
        );
        const print = () => {
          try {
            console.log("Pairing code (5 minutes):", newCode());
          } catch {
            console.error("Could not issue code");
          }
        };
        print();
        process.stdin.once("end", () => stop.abort());
        process.stdin.on("data", print);
        if (!stop.signal.aborted) await once(stop.signal, "abort");
        process.stdin.off("data", print);
        process.stdin.pause();
      }, stop.signal);
      break;
    }
    case "install":
      await install(env);
      console.log("Order dashboard configured.");
      break;
    case "register":
    case "unregister":
      await register(
        await read(),
        env.CHATWOOT_ADMIN_TOKEN,
        action === "unregister",
      );
      console.log("Dashboard Apps updated.");
      break;
    case "pair":
      console.log(await pair(await read(), env.CHATWOOT_AGENT_TOKEN));
      break;
    case "rotate": {
      const c = await read();
      const next = await issue(c, env.ADMIN_TOKEN, c);
      await writeFile(file + ".new", JSON.stringify(next), {
        mode: 0o600,
        flag: "wx",
      });
      await rename(file + ".new", file);
      console.log(
        "Issuer replaced. Restart serve. Revoking previous issuer",
        c.credentialId,
      );
      await createClient({
        baseUrl: c.bi,
        token: env.ADMIN_TOKEN,
      }).revokeServiceCredential(c.credentialId);
      break;
    }
    case "serve": {
      const c = await read(),
        server = await service(c);
      server.listen(
        Number(env.PORT || new URL(c.app).port || 4297),
        "127.0.0.1",
      );
      await once(server, "listening");
      console.log("Listening on loopback port", server.address().port);
      for (const signal of ["SIGINT", "SIGTERM"])
        process.once(signal, () => server.close());
      break;
    }
    case undefined:
    case "--help":
    case "help":
      console.log(
        "flashboard-chatwoot demo | install | register | serve | pair | rotate | unregister",
      );
      break;
    default:
      throw Error("Unknown command");
  }
}
run(process.argv[2]).catch((error) => {
  console.error(
    "Operation failed. Check origins, the private directory, server availability and permissions.",
  );
  if (error.publicMessage) console.error(error.publicMessage);
  process.exitCode = 1;
});
