# Listen for iframe query completion

A successful iframe load only tells you the document loaded. To remove a chart spinner, subscribe to the chart's query status. Use the controller from `@flash_board/client/embed` with a [controlled session](allowed-origins.md).

```ts
import { createDashboard } from "@flash_board/client/embed";

export function mount(
  frame: HTMLIFrameElement,
  session: { url: string },
  update: (chart: string, status: string, request: string) => void,
) {
  const controller = createDashboard({ frame, session });
  const off = controller.on("chart", (event) => {
    update(event.chartId, event.status, event.requestId);
  });
  return {
    controller,
    dispose: () => {
      off();
      controller.destroy();
    },
  };
}
```

Expect `loading`, then `success` or `error`. Correlate by chart and request ID so an earlier request cannot replace a newer status. The optional `serverRequestId` is useful for [runtime diagnostics](../QUERY_RUNTIME.md).

Await `controller.ready()` and check that capabilities include `refresh` before enabling your button. Resolving `refresh()` acknowledges the command. Continue listening for the query outcome. Subscribe to `stateChanged` separately for selections and call `dispose()` on unmount.

For an expired viewer, [renew the session](renew-embed-session.md). For a route change that removes the iframe, [save a private bookmark](deep-links.md).

## Keep a separate state for every chart

| Event                           | Chart A    | Chart B | What the host should show          |
| ------------------------------- | ---------- | ------- | ---------------------------------- |
| A1 and B1 start                 | Loading    | Loading | Two placeholders                   |
| B1 succeeds                     | Loading    | Ready   | B is usable immediately            |
| A2 starts after a filter change | Loading A2 | Ready   | Replace A’s pending request ID     |
| A1 finishes late                | Loading A2 | Ready   | Ignore A1                          |
| A2 fails                        | Error      | Ready   | Offer a retry for A and preserve B |

Use the pair `chartId` and `requestId` for local state. Track the newest loading event per chart. Accept a terminal event only for that ID. Drop this map when replacing the controller. The browser’s request ID and the optional server diagnostic ID serve different purposes.
