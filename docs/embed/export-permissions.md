# Control dashboard CSV exports

Use the `exportCsv` permission to decide whether to offer the built-in download and client CSV export. A user who can read rows can still copy those values. Limit the underlying data before granting read access.

## Grant only the operations needed

For a fixed aggregate use `permissions: {}`. For an analyst who can filter the chart and export its aggregate, issue `permissions: { filters: true, exportCsv: true }`. A dashboard-level cap still applies. Keep detail access disabled unless the user may inspect individual records.

```ts
import type { FlashboardClient } from "@flash_board/client";

export async function downloadSummary(viewer: FlashboardClient, id: string) {
  const file = await viewer.exportChart(id, "monthly", []);
  if (file.truncated) throw Error("Narrow the requested period");
  return file.content;
}
```

The client uses the [chart query](query-chart.md) route with an export request and serializes the bounded result to CSV. A denied export raises `VIEWER_OPERATION_DENIED` (403). This operation does not create a bulk database export.

## Check a denied download

1. Issue a fixed summary grant and confirm the total is readable. Try the export through the client with the same viewer.
2. Issue the analyst grant for the same tenant. Check the CSV rows against the filtered source. Repeat as a second customer.
3. If a permitted download fails inside a sandboxed iframe, check the browser’s `allow-downloads` setting and the [iframe setup](../EMBEDDING.md).

[Run the tenant and CSV example](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/).

## What a successful export proves

An export of grouped revenue contains one row per group. In the [PostgreSQL sample](viewer-http.md), three orders produce two country groups. A two-row file can be complete even when it contains no order IDs.

Compare the column names, filters and totals against the screen. Check truncation before offering a full report. If customers need individual orders, review drill and detail permissions separately. Turning off CSV cannot prevent someone from copying values already visible in the browser.
