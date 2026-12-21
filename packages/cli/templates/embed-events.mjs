// Browser-only observer. Notifications never grant access or mint sessions.
export function observeEmbed({ frame, onEvent = () => {}, target = window }) {
  let current;
  let stopped = false;
  const listeners = new Map();
  const pending = new Map();
  const failure = (code) => Object.assign(new Error(code), { code });
  function emit(kind, detail) {
    for (const callback of listeners.get(kind) ?? []) callback(detail);
  }
  function reset(code) {
    clearTimeout(current?.timer);
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(failure(code));
    }
    pending.clear();
    current = undefined;
  }
  function ready() {
    if (stopped) return Promise.reject(failure("DESTROYED"));
    if (!current) return Promise.reject(failure("NO_SESSION"));
    if (current.restoreError) return Promise.reject(current.restoreError);
    if (current.capabilities)
      return Promise.resolve(structuredClone(current.info));
    if (current.unsupported)
      return Promise.reject(failure("UNSUPPORTED_PROTOCOL"));
    if (!current.waiting) {
      current.waiting = new Promise((resolve, reject) =>
        pending.set("ready", { resolve, reject }),
      );
      const session = current;
      session.timer = setTimeout(() => {
        if (current !== session) return;
        session.unsupported = true;
        pending.get("ready")?.reject(failure("UNSUPPORTED_PROTOCOL"));
        pending.delete("ready");
      }, 5000);
    }
    return current.waiting;
  }
  function command(name, payload) {
    if (stopped) return Promise.reject(failure("DESTROYED"));
    if (!current?.capabilities) {
      const session = current;
      return ready().then(() => {
        if (session !== current)
          throw failure(stopped ? "DESTROYED" : "SESSION_REPLACED");
        return command(name, payload);
      });
    }
    if (!current.capabilities.includes(name))
      return Promise.reject(failure("UNSUPPORTED_OPERATION"));
    if (pending.size >= 64) return Promise.reject(failure("BUSY"));
    const requestId = target.crypto.randomUUID();
    const { origin, channel, dashboardId } = current;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(failure("TIMEOUT"));
      }, 5000);
      pending.set(requestId, { resolve, reject, timer, name });
      try {
        frame.contentWindow.postMessage(
          {
            protocol: "flashboard.embed",
            version: 2,
            kind: "command",
            channel,
            dashboardId,
            requestId,
            command: name,
            ...(payload === undefined ? {} : { payload }),
          },
          origin,
        );
      } catch {
        clearTimeout(timer);
        pending.delete(requestId);
        reject(failure("SEND_FAILED"));
      }
    });
  }
  function receive(event) {
    if (
      !current ||
      event.source !== frame.contentWindow ||
      event.origin !== current.origin
    )
      return;
    const data = event.data;
    if (data?.version === 2) {
      if (
        data.protocol !== "flashboard.embed" ||
        data.channel !== current.channel ||
        data.dashboardId !== current.dashboardId ||
        current.unsupported
      )
        return;
      if (current.restoreError) return;
      if (current.restoring && !current.capabilities) {
        if (data.kind === "requestBookmark" && current.bookmark) {
          frame.contentWindow.postMessage(
            {
              protocol: "flashboard.embed",
              version: 2,
              channel: current.channel,
              dashboardId: current.dashboardId,
              kind: "restoreBookmark",
              bookmark: current.bookmark,
            },
            current.origin,
          );
          delete current.bookmark;
          return;
        }
        if (
          data.kind === "bookmarkRejected" ||
          (data.kind === "ready" &&
            (current.bookmark || !data.bookmarkFingerprint))
        ) {
          clearTimeout(current.timer);
          current.restoreError = Object.assign(failure("BOOKMARK_INVALID"), {
            field:
              typeof data.field === "string"
                ? data.field.slice(0, 160)
                : "bookmark.protocol",
          });
          pending.get("ready")?.reject(current.restoreError);
          pending.delete("ready");
          delete current.bookmark;
          return;
        }
      }
      if (
        data.kind === "ready" &&
        !current.capabilities &&
        Array.isArray(data.capabilities) &&
        data.capabilities.length <= 4 &&
        data.capabilities.includes("refresh") &&
        data.capabilities.every((name) =>
          ["refresh", "reset", "getState", "setState"].includes(name),
        )
      ) {
        clearTimeout(current.timer);
        current.capabilities = [...data.capabilities];
        current.stateSequence = 0;
        const controls =
          current.capabilities.includes("getState") &&
          Array.isArray(data.controls)
            ? data.controls
                .slice(0, 20)
                .filter(
                  (c) =>
                    c &&
                    typeof c.field === "string" &&
                    typeof c.label === "string" &&
                    ["text", "number"].includes(c.type),
                )
                .map(({ field, label, type }) => ({ field, label, type }))
            : [];
        const info = {
          ...(current.capabilities.includes("getState") &&
          typeof data.bookmarkFingerprint === "string" &&
          /^[a-f0-9]{64}$/.test(data.bookmarkFingerprint)
            ? { bookmarkFingerprint: data.bookmarkFingerprint }
            : {}),
          ...(Array.isArray(data.actions) && data.actions.includes("openOrder")
            ? { actions: ["openOrder"] }
            : {}),
          capabilities: [...current.capabilities],
          ...(controls.length ? { controls } : {}),
        };
        current.info = structuredClone(info);
        pending.get("ready")?.resolve(info);
        pending.delete("ready");
        emit("ready", info);
      } else if (
        data.kind === "action" &&
        current.info?.actions?.includes("openOrder") &&
        data.name === "openOrder" &&
        Number.isSafeInteger(data.sequence) &&
        data.sequence > current.stateSequence &&
        typeof data.payload?.orderId === "string" &&
        /^[1-9][0-9]{0,18}$/.test(data.payload.orderId) &&
        Object.keys(data.payload).length === 1
      ) {
        current.stateSequence = data.sequence;
        emit("action", {
          name: "openOrder",
          payload: { orderId: data.payload.orderId },
        });
      } else if (
        data.kind === "stateChanged" &&
        current.capabilities?.includes("getState") &&
        Number.isSafeInteger(data.sequence) &&
        data.sequence > current.stateSequence &&
        data.state?.version === 1
      ) {
        current.stateSequence = data.sequence;
        emit("stateChanged", data.state);
      } else if (
        data.kind === "ack" &&
        current.capabilities &&
        data.requestId !== "ready" &&
        typeof data.ok === "boolean"
      ) {
        const item = pending.get(data.requestId);
        if (!item) return;
        clearTimeout(item.timer);
        pending.delete(data.requestId);
        if (data.ok && item.name === "getState" && data.state?.version !== 1)
          item.reject(failure("INVALID_STATE"));
        else if (data.ok)
          item.resolve(item.name === "getState" ? data.state : undefined);
        else if (typeof data.field === "string")
          item.reject(
            Object.assign(failure("INVALID_STATE"), {
              field: data.field.slice(0, 160),
            }),
          );
        else item.reject(failure("COMMAND_REJECTED"));
      }
      return;
    }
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
    emit(detail.kind, detail);
  }
  target.addEventListener("message", receive);
  const api = {
    ready,
    refresh: () => command("refresh"),
    getState: () => command("getState"),
    async getBookmark() {
      const session = current;
      const { bookmarkFingerprint: fingerprint } = await ready();
      if (!fingerprint) throw failure("BOOKMARK_UNAVAILABLE");
      if (session !== current) throw failure("SESSION_REPLACED");
      const state = await command("getState");
      if (session !== current) throw failure("SESSION_REPLACED");
      return {
        version: 1,
        dashboardId: session.dashboardId,
        fingerprint,
        state,
      };
    },
    setState: (patch) => command("setState", patch),
    setFilters: (filters) => command("setState", { version: 1, filters }),
    setDateRange: (id, range) =>
      command("setState", { version: 1, dates: { [id]: range } }),
    setComparison: (id, range, baseline) =>
      command("setState", {
        version: 1,
        dates: { [id]: { kind: "comparison", range, baseline } },
      }),
    reset: () => command("reset"),
    on(kind, callback) {
      if (stopped) throw failure("DESTROYED");
      if (typeof callback !== "function")
        throw new TypeError("Expected a listener");
      if (!listeners.has(kind)) listeners.set(kind, new Set());
      const group = listeners.get(kind);
      group.add(callback);
      return () => group.delete(callback);
    },
    destroy() {
      if (stopped) return;
      api.stop();
      frame.removeAttribute("src");
    },
    navigate(sessionUrl, bookmark) {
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
      if (bookmark !== undefined) {
        if (
          !bookmark ||
          bookmark.dashboardId !== dashboardId ||
          bookmark.version !== 1
        )
          throw failure("BOOKMARK_INVALID");
        hash.set("restore", "1");
      } else hash.delete("restore");
      url.hash = hash.toString();
      reset("SESSION_REPLACED");
      current = {
        origin: url.origin,
        dashboardId,
        channel,
        sequence: 0,
        restoring: bookmark !== undefined,
        bookmark: structuredClone(bookmark),
      };
      frame.src = url.href;
    },
    clear() {
      reset("SESSION_REPLACED");
      frame.removeAttribute("src");
    },
    stop() {
      reset("DESTROYED");
      listeners.clear();
      stopped = true;
      target.removeEventListener("message", receive);
    },
  };
  return api;
}
export function createDashboard({ frame, session, onEvent, bookmark }) {
  const controller = observeEmbed({ frame, onEvent });
  try {
    controller.navigate(session.url, bookmark);
    return controller;
  } catch (error) {
    controller.stop();
    throw error;
  }
}
