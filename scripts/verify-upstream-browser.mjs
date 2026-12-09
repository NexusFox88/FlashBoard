import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";
const python = process.env.CONNECTOR_PYTHON;
if (!python || !isAbsolute(python) || !process.env.TEST_DATABASE_URL) {
  throw new Error(
    "Set absolute CONNECTOR_PYTHON and dedicated TEST_DATABASE_URL",
  );
}
const child = spawn(
  process.execPath,
  ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      DATA_EXECUTOR: "upstream",
      UPSTREAM_PYTHON: python,
      UPSTREAM_SCHEMAS: '["public"]',
      UPSTREAM_TIMEOUT_MS: "30000",
      // Explicit until upstream literal-search semantics are verified.
      BROWSER_FILTER_OPERATOR: "eq",
    },
  },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => child.kill(signal));
child.on("error", () => {
  console.error("Could not start browser verification");
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
