import { StateFieldError, restoreSelection } from "@flash_board/react";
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
      ...(dashboard.bookmarkFingerprint
        ? { bookmarkFingerprint: dashboard.bookmarkFingerprint }
        : {}),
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

// Resolve a private selection before mounting any chart. No values in the URL.
export function prepareBookmark(
  target: ReturnType<typeof readNotificationTarget>,
  host: Window = window,
) {
  return async (
    dashboard: import("@flash_board/schema").Dashboard,
    signal: AbortSignal,
  ) => {
    if (
      !target ||
      host.parent === host ||
      dashboard.controlOrigin !== target.parentOrigin ||
      !uuid.test(target.channel)
    )
      throw new Error("Bookmark origin unavailable.");
    const base = {
      protocol: "flashboard.embed",
      version: 2,
      channel: target.channel,
      dashboardId: dashboard.id,
    };
    const send = (data: Record<string, unknown>) =>
      host.parent.postMessage({ ...base, ...data }, target.parentOrigin);
    const rejectBookmark = (field: string): never => {
      send({ kind: "bookmarkRejected", field });
      throw new Error(
        "Saved view unavailable (" +
          field +
          "). Open the default view from your application.",
      );
    };
    if (!dashboard.bookmarkFingerprint)
      return rejectBookmark("bookmark.permissions");
    const input = await new Promise<unknown>((resolve, reject) => {
      const stop = () => {
        clearTimeout(timer);
        host.removeEventListener("message", receive);
        signal.removeEventListener("abort", abort);
      };
      const abort = () => {
        stop();
        reject(new Error("Session replaced"));
      };
      const receive = (event: MessageEvent) => {
        const m = event.data;
        if (
          event.source !== host.parent ||
          event.origin !== target.parentOrigin ||
          m?.kind !== "restoreBookmark" ||
          m.version !== 2 ||
          m.channel !== base.channel ||
          m.protocol !== base.protocol ||
          m.dashboardId !== base.dashboardId
        )
          return;
        stop();
        resolve(m.bookmark);
      };
      const timer = setTimeout(() => {
        stop();
        reject(new Error("Saved view timed out."));
      }, 5000);
      signal.addEventListener("abort", abort, { once: true });
      host.addEventListener("message", receive);
      send({ kind: "requestBookmark" });
    });
    try {
      return restoreSelection(dashboard, input);
    } catch (e) {
      return rejectBookmark(
        e instanceof StateFieldError ? e.message : "bookmark.format",
      );
    }
  };
}
