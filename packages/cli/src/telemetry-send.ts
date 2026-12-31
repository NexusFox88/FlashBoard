import { deliver } from "./telemetry.js";

// Bound both the handoff and the lifetime, including DNS resolution.
setTimeout(() => process.exit(0), 12000).unref();
try {
  let json = "";
  for await (const chunk of process.stdin) {
    if (json.length + chunk.length > 512) process.exit(0);
    json += chunk.toString("utf8");
  }
  await deliver(JSON.parse(json));
} catch {
  /* No diagnostics or retry queue. */
}
