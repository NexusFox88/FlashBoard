import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "./handler.mjs";
test("missing identity cannot be replaced with browser policy", async () => {
  process.env.APP_ORIGIN = "https://app.example";
  delete process.env.FLASHBOARD_SAMPLE;
  const post = (origin, action = "data") =>
    handle(
      new Request("https://app.example/api/flashboard?action=" + action, {
        method: "POST",
        headers: { origin },
        body: JSON.stringify({ tenantId: "acme" }),
      }),
    );
  assert.equal((await post("https://other.example")).status, 403);
  assert.equal((await post(process.env.APP_ORIGIN)).status, 401);
  assert.equal((await post(process.env.APP_ORIGIN, "Ada")).status, 403);
});
