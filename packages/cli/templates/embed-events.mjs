// Browser-only observer. Notifications never grant access or mint sessions.
export function observeEmbed({ frame, onEvent, target = window }) {
  let current;
  let stopped = false;
  function receive(event) {
    if (
      !current ||
      event.source !== frame.contentWindow ||
      event.origin !== current.origin
    )
      return;
    const data = event.data;
    if (
      !data ||
      typeof data !== "object" ||
      data.protocol !== "flashboard.embed" ||
      data.version !== 1 ||
      data.channel !== current.channel ||
      data.dashboardId !== current.dashboardId ||
      !Number.isSafeInteger(data.sequence) ||
      data.sequence <= current.sequence
    )
      return;
    let detail;
    if (
      data.kind === "dashboard" &&
      ["loading", "loaded", "error"].includes(data.status)
    ) {
      detail = {
        kind: "dashboard",
        status: data.status,
        dashboardId: current.dashboardId,
      };
    } else if (
      data.kind === "chart" &&
      ["loading", "success", "error"].includes(data.status) &&
      typeof data.chartId === "string" &&
      data.chartId.length > 0 &&
      data.chartId.length <= 200 &&
      typeof data.requestId === "string" &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(data.requestId)
    ) {
      detail = {
        kind: "chart",
        status: data.status,
        dashboardId: current.dashboardId,
        chartId: data.chartId,
        requestId: data.requestId,
        ...(typeof data.serverRequestId === "string" &&
        /^[0-9a-f-]{36}$/i.test(data.serverRequestId)
          ? { serverRequestId: data.serverRequestId }
          : {}),
      };
    } else if (
      data.kind === "calendar" &&
      data.status === "changed" &&
      Number.isInteger(data.activeCount) &&
      data.activeCount >= 0 &&
      data.activeCount <= 5
    ) {
      detail = {
        kind: "calendar",
        status: "changed",
        dashboardId: current.dashboardId,
        activeCount: data.activeCount,
      };
    } else return;
    current.sequence = data.sequence;
    onEvent(detail);
  }
  target.addEventListener("message", receive);
  return {
    navigate(sessionUrl) {
      if (stopped) throw new Error("Embed observer is stopped");
      const url = new URL(sessionUrl);
      const match = url.pathname.match(/^\/embed\/([^/]+)$/);
      if (
        !/^https?:$/.test(url.protocol) ||
        url.username ||
        url.password ||
        !match
      )
        throw new Error("Invalid embed URL");
      const parentOrigin = new URL(target.location.origin);
      if (!/^https?:$/.test(parentOrigin.protocol))
        throw new Error("Invalid parent origin");
      const channel = target.crypto.randomUUID();
      const dashboardId = decodeURIComponent(match[1]);
      const hash = new URLSearchParams(url.hash.slice(1));
      if (!hash.get("token")) throw new Error("Missing embed credential");
      hash.set("parentOrigin", parentOrigin.origin);
      hash.set("channel", channel);
      url.hash = hash.toString();
      current = { origin: url.origin, dashboardId, channel, sequence: 0 };
      frame.src = url.href;
    },
    clear() {
      current = undefined;
      frame.removeAttribute("src");
    },
    stop() {
      current = undefined;
      stopped = true;
      target.removeEventListener("message", receive);
    },
  };
}
