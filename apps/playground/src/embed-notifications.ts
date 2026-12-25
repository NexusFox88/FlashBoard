import type { EmbedStatus, ChartQueryStatus } from "@flash_board/react";

export function readNotificationTarget(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const channel = params.get("channel") ?? "";
  const parentOrigin = params.get("parentOrigin") ?? "";
  try {
    const origin = new URL(parentOrigin);
    if (
      !/^https?:$/.test(origin.protocol) ||
      origin.origin !== parentOrigin ||
      !/^[a-f0-9-]{36}$/.test(channel)
    )
      return undefined;
    return { parentOrigin, channel };
  } catch {
    return undefined;
  }
}

export function createEmbedNotifier(
  target: ReturnType<typeof readNotificationTarget>,
  dashboardId: string,
) {
  let sequence = 0;
  return (
    event:
      | EmbedStatus
      | ChartQueryStatus
      | { kind: "calendar"; dashboardId: string; activeCount: number },
  ) => {
    if (
      !target ||
      window.parent === window ||
      event.dashboardId !== dashboardId
    )
      return;
    if (
      "kind" in event &&
      (event.kind !== "calendar" ||
        !Number.isInteger(event.activeCount) ||
        event.activeCount < 0 ||
        event.activeCount > 5)
    )
      return;
    // Explicit field selection: never forward errors, data, filters or credentials.
    const payload =
      "kind" in event
        ? {
            kind: "calendar",
            status: "changed",
            activeCount: event.activeCount,
          }
        : "chartId" in event
          ? {
              kind: "chart",
              status: event.status,
              chartId: event.chartId,
              requestId: event.requestId,
              ...(event.serverRequestId &&
              /^[0-9a-f-]{36}$/i.test(event.serverRequestId)
                ? { serverRequestId: event.serverRequestId }
                : {}),
            }
          : { kind: "dashboard", status: event.status };
    window.parent.postMessage(
      {
        protocol: "flashboard.embed",
        version: 1,
        channel: target.channel,
        dashboardId,
        sequence: ++sequence,
        ...payload,
      },
      target.parentOrigin,
    );
  };
}
