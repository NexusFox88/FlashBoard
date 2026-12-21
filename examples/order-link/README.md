# From a sales row to your order page

Use matching development builds of the server, renderer and browser client. Sign in as a user who can read orders. Keep the dashboard's tenant policy in force. Use the existing order ID, never a row number or a displayed amount.

1. Add the following dashboard permissions and chart to your definition. Replace `sales` with the registered dataset ID. If your source uses bigint IDs, project the ID as decimal text to avoid browser rounding. Each ID must contain 1 to 19 digits and start with a nonzero digit.

```json
{
  "title": "Orders",
  "permissions": { "details": true, "actions": ["openOrder"] },
  "charts": [
    {
      "id": "orders",
      "title": "Orders",
      "type": "table",
      "query": { "datasetId": "sales", "dimensions": ["id", "market"] },
      "action": { "name": "openOrder", "field": "id" }
    }
  ]
}
```

2. In your server's session endpoint, grant `{ details: true, actions: ["openOrder"] }` in `permissions` only to eligible viewers. Sign the application origin as `controlOrigin`. Keep your existing tenant filters and renderer origin. For a drill detail, also grant `drill` in both policies and include the ID in the detail columns.
3. Connect your router to the iframe in the browser. The session comes from your authenticated endpoint.

```js
import { createDashboard } from "@flash_board/client/embed";
import { attachOrderLink } from "./host.mjs";

const board = createDashboard({ frame, session });
const detach = attachOrderLink(board, {
  async readOrder(id) {
    const response = await fetch("/api/orders/" + encodeURIComponent(id), {
      cache: "no-store",
    });
    return response.ok ? (await response.json()).order : null;
  },
  navigate: (path) => router.push(path),
  onDenied: () => showNotice("This order is unavailable."),
});
```

4. On the server, use `findOrder(db, principal, id)` in [host.mjs](host.mjs) as a PostgreSQL example. Derive the principal from the current verified login. Check order-read privileges before calling the helper. Return its HTTP status and the order only on success. The order page must repeat these checks on each visit. Do not accept a tenant from the browser.
5. Call `detach()` before switching accounts or leaving the page. Destroy the old controller. In the [test fixture](../../tests/fixture.sql) alpha can open order 1, sees an unavailable message for order 6 and stays on the dashboard. Beta can open order 6.

Run `npx tsx --test tests/order-link.test.mjs tests/host-control.test.mjs tests/mcp.test.mjs` and `npm run test:browser -- --grep G04` after [test setup](../../docs/TESTING.md). Use a dedicated PostgreSQL fixture for the tenant assertions.
