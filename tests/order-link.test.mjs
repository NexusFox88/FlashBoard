import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { attachOrderLink, findOrder } from "../examples/order-link/host.mjs";
import { dashboardInputSchema } from "@flash_board/schema";
test("G04 only an explicitly projected order identifier may trigger a navigation", () => {
  const definition = {
    title: "Orders",
    charts: [
      {
        id: "orders",
        title: "Orders",
        type: "table",
        query: { datasetId: "orders", dimensions: ["id", "total"] },
        action: { name: "openOrder", field: "id" },
      },
    ],
  };
  assert.ok(dashboardInputSchema.safeParse(definition).success);
  for (const action of [
    { name: "openOrder", field: "secret" },
    { name: "openUrl", field: "id" },
    { name: "openOrder", field: "id", url: "https://invalid.test" },
  ]) {
    const chart = { ...definition.charts[0], action };
    assert.equal(
      dashboardInputSchema.safeParse({ ...definition, charts: [chart] })
        .success,
      false,
    );
  }
});
test(
  "G04 signed-in host checks tenant access and ignores stale navigation",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = new pg.Client({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    await db.connect();
    t.after(() => db.end());
    let event;
    const routes = [];
    const app = {
      on(kind, handler) {
        assert.equal(kind, "action");
        event = handler;
        return () => {};
      },
    };
    const invoke = (orderId) =>
      event({ name: "openOrder", payload: { orderId } });
    let denied = 0;
    const detach = attachOrderLink(app, {
      readOrder: async (id) =>
        (await findOrder(db, { tenantId: "alpha" }, id)).order,
      navigate: (path) => routes.push(path),
      onDenied: () => denied++,
    });
    await invoke("1");
    await invoke("6");
    await invoke("../6");
    assert.deepEqual(routes, ["/orders/1"]);
    assert.equal(denied, 1);
    assert.equal((await findOrder(db, { tenantId: "beta" }, "6")).status, 200);
    assert.equal((await findOrder(db, null, "6")).status, 401);
    const pending = invoke("2");
    detach();
    await pending;
    assert.equal(routes.length, 1);
  },
);
