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
