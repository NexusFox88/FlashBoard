# Query a saved chart

`POST /api/dashboards/:id/charts/:chartId/query` · Use a viewer token scoped to this dashboard for customer requests.

Use this endpoint when a saved chart defines the calculation and your application owns the visual design. The example reads the monthly revenue chart in the [Recharts starter](https://nexusfox88.github.io/FlashBoard/recharts-embedded-dashboard/).

```ts
import { createClient } from "@flash_board/client";

export async function monthly(
  service: string,
  token: string,
  dashboardId: string,
  signal: AbortSignal,
) {
  const viewer = createClient({ baseUrl: service, token });
  const result = await viewer.queryChart(dashboardId, "monthly", [], {
    signal,
  });
  if (result.truncated) throw Error("Request an aggregate for the full period");
  return result.rows;
}
```

In a browser the request origin must match the grant. A backend making this call on behalf of the viewer must send the exact configured renderer Origin. See the [server route](https://github.com/NexusFox88/FlashBoard/blob/main/examples/supabase/app/api/revenue/route.js).

## Verify the result

The minimal request body is `{"filters":[]}`. The result includes `columns`, `rows`, `rowCount` and `truncated`. For the Acme fixture expect 12 rows with month, country and revenue. January contains 250 for US and 130 for GB. A table and a chart can share those rows.

Use [row policies](row-level-security.md) to constrain the records. A chart ID chooses a visualization. It does not restrict a token to that chart alone. Put sensitive charts on a separate dashboard.

For custom groupings, see [custom chart queries](../reference/API.md#custom-chart-queries). For CSV downloads use [exportChart](export-permissions.md).

## Distinguish an empty chart from an incomplete one

| Result                               | Render                                        | Next call                                                                                   |
| ------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `rowCount: 0` and `truncated: false` | An empty state with the active filters        | Wait for the viewer to change a filter.                                                     |
| Nonempty rows with a null measure    | A missing value, distinct from a numeric zero | Inspect the input for missing amounts or an undefined ratio.                                |
| `truncated: true`                    | Clearly label the partial result              | Ask for an aggregate or a narrower selection. Do not sum the visible page as a grand total. |
| `403`                                | Remove old rows and export actions            | Check origin, membership and the operation allowed by the grant.                            |

To correlate a slow chart with service logs, capture the HTTP `X-Request-Id`. For embedded chart events, use [serverRequestId](iframe-events.md) when present.
