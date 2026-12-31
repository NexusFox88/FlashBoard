# Reuse an order query in a customer dashboard

Compare two ways to implement the same report on Node.js 24. Both use the same in-memory SQLite orders, viewer membership and eight existing metric functions. No accounts or running services are required.

```sh
cd examples/business-queries
npm install --ignore-scripts --workspaces=false
npm test
npm start
```

Open the loopback URL printed by the server. [The React view](charts.jsx) uses one headless hook for Recharts and Apache ECharts. Click **West** in either chart, open **Priced orders** and verify both rows. Switch back, reset the filter and choose **East**. The margin should be unknown. The region buttons support the same interaction from a keyboard.

The preview always uses a synthetic viewer. Keep it on localhost. Replace this binding with your verified server session when integrating into an application.

## Why the margin is 14%

December contains a repeated delivery, two orders with known costs and one with an unknown cost. Revenue includes all three unique orders. Margin uses only the two whose costs are known.

| Measure                 | Calculation           | Result |
| ----------------------- | --------------------- | ------ |
| Revenue in cents        | 1,000 + 9,000 + 2,000 | 12,000 |
| Eligible revenue        | 1,000 + 9,000         | 10,000 |
| Profit on priced orders | 10,000 − 8,600        | 1,400  |
| Margin                  | 1,400 / 10,000        | 14%    |

The margin card opts in to an explanation. Its eligibility rule excludes unknown costs from both the ratio and the drill into priced orders. Other panels still include those orders. Filter to **East** and margin is undefined. The January order has a known zero cost and counts as free. The sample excludes January with a half-open date range. Two teams share an order ID. The membership check runs before the lookup.

## Which parts should you keep?

- [orders.mjs](orders.mjs) owns the query and the calculation rules. Replace the synthetic user map with your server session and a current membership check.
- [native.mjs](native.mjs) implements a fixed API and returns its existing JSON shape. This is a good fit when you have one stable report and your own UI.
- [sdk.mjs](sdk.mjs) declares the fields, metrics, chart types and safe detail columns. Its `report` function adapts the old JSON contract. For a new UI, use `dashboard` directly and skip the translation. Pass `{ viewer: verifiedUserId }` from your server to `dashboard.handle(request, context)`.
- [compare.mjs](compare.mjs) checks both implementations against known totals and tests switching between a single chart, the full report and restricted order details. It also tries invalid dates, conflicting IDs, forged scope and access after removal.

```tsx
import { Dashboard } from "@flash_board/sdk/react";
import "@flash_board/sdk/styles.css";

<Dashboard endpoint="/api/orders" viewerKey={viewerKey} chartId="byRegion" />;
```

Remove `chartId` for the full dashboard. Use a non-secret `viewerKey` that changes when the user or team changes. Every chart and exposed column on this endpoint must share the same audience. Each new page reads current data. Use an immutable snapshot in your application if you need exact multi-page consistency.

This example is for bounded results. Ask the database for up to 5,001 rows so an overflow is detectable. Switch to [database aggregation](../../integrations/sdk) for larger workloads.
