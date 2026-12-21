import type { ConnectViewer } from "@flash_board/react";
import type { readNotificationTarget } from "./embed-notifications.js";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function connectParent(
  target: ReturnType<typeof readNotificationTarget>,
  host: Window = window,
): ConnectViewer {
  return (dashboard, viewer) => {
    if (
      !target ||
      host.parent === host ||
      dashboard.controlOrigin !== target.parentOrigin ||
      !uuid.test(target.channel)
    )
      return;
    const origin = target.parentOrigin;
    const base = {
      protocol: "flashboard.embed",
      version: 2,
      dashboardId: dashboard.id,
      channel: target.channel,
    };
    const seen = new Set<string>();
    const send = (message: Record<string, unknown>) =>
      host.parent.postMessage({ ...base, ...message }, origin);
    function receive(event: MessageEvent) {
      if (event.source !== host.parent || event.origin !== origin) return;
      const m = event.data;
      if (
        !m ||
        typeof m !== "object" ||
        Array.isArray(m) ||
        m.kind !== "command" ||
        m.protocol !== base.protocol ||
        m.version !== 2 ||
        m.dashboardId !== base.dashboardId ||
        m.channel !== base.channel ||
        typeof m.requestId !== "string" ||
        !uuid.test(m.requestId) ||
        seen.has(m.requestId) ||
        m.command !== "refresh" ||
        Object.keys(m).length !== 7
      )
        return;
      if (seen.size >= 4096) {
        send({ kind: "ack", requestId: m.requestId, ok: false });
        return;
      }
      seen.add(m.requestId);
      viewer.refresh();
      send({ kind: "ack", requestId: m.requestId, ok: true });
    }
    host.addEventListener("message", receive);
    send({ kind: "ready", capabilities: ["refresh"] });
    return () => host.removeEventListener("message", receive);
  };
}
