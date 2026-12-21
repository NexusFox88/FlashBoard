import { StateFieldError } from "@flash_board/react";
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
    const canRead =
      !!dashboard.permissions?.stateControls?.length ||
      !!dashboard.permissions?.statePaths;
    const capabilities = [
      "refresh",
      "setState",
      "reset",
      ...(canRead ? ["getState"] : []),
    ];
    let sequence = 0;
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
        !capabilities.includes(m.command) ||
        (m.command === "setState"
          ? !Object.hasOwn(m, "payload") || Object.keys(m).length !== 8
          : Object.keys(m).length !== 7)
      )
        return;
      if (seen.size >= 4096) {
        send({ kind: "ack", requestId: m.requestId, ok: false });
        return;
      }
      seen.add(m.requestId);
      const ack = { kind: "ack", requestId: m.requestId };
      try {
        if (m.command === "refresh") viewer.refresh();
        if (m.command === "reset") viewer.reset();
        if (m.command === "setState") viewer.setState(m.payload);
        send({
          ...ack,
          ok: true,
          ...(m.command === "getState" ? { state: viewer.getState() } : {}),
        });
      } catch (error) {
        send({
          ...ack,
          ok: false,
          ...(error instanceof StateFieldError
            ? { field: error.message.slice(0, 160) }
            : {}),
        });
      }
    }
    host.addEventListener("message", receive);
    const unsubscribe = canRead
      ? viewer.subscribe((state) =>
          send({ kind: "stateChanged", sequence: ++sequence, state }),
        )
      : undefined;
    const allowOrder =
      dashboard.permissions?.actions?.includes("openOrder") &&
      dashboard.charts.some((c) => c.action?.name === "openOrder");
    const stopActions = allowOrder
      ? viewer.onAction(({ name, payload }) => {
          if (
            name === "openOrder" &&
            /^[1-9][0-9]{0,18}$/.test(payload.orderId)
          )
            send({
              kind: "action",
              sequence: ++sequence,
              name,
              payload: { orderId: payload.orderId },
            });
        })
      : undefined;
    const controls = dashboard.filters
      ?.filter((f) => dashboard.permissions?.stateControls?.includes(f.field))
      .map(({ field, label, type }) => ({ field, label, type }));
    send({
      kind: "ready",
      capabilities,
      ...(controls?.length ? { controls } : {}),
      ...(allowOrder ? { actions: ["openOrder"] } : {}),
    });
    return () => {
      unsubscribe?.();
      stopActions?.();
      host.removeEventListener("message", receive);
    };
  };
}
