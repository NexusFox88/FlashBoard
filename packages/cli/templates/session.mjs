/** Fixed-message HTTP failure; never retain response bodies or credentials. */
export class SessionRequestError extends Error {
  constructor(status) {
    super("Session request failed");
    this.name = "SessionRequestError";
    this.clearSession = status === 401 || status === 403;
    this.retryable =
      status === 408 || status === 429 || (status >= 500 && status <= 599);
  }
}

/** Browser-neutral session renewal controller; signing stays in the host backend. */
export function createSessionController({
  issue,
  onSession,
  onStatus = () => {},
  now = Date.now,
  schedule = setTimeout,
  cancel = clearTimeout,
}) {
  let stopped = false;
  let automaticStopped = false;
  let pending;
  let timer;
  let expiry = 0;
  let failures = 0;
  const clear = () => {
    if (timer !== undefined) cancel(timer);
    timer = undefined;
  };
  const later = (delay) => {
    clear();
    timer = schedule(() => {
      timer = undefined;
      void refresh();
    }, delay);
  };
  function refresh() {
    if (stopped) return Promise.resolve();
    if (pending) return pending;
    clear();
    onStatus({ state: "renewing" });
    pending = Promise.resolve()
      .then(issue)
      .then((session) => {
        if (stopped) return;
        const expires = Date.parse(session.expiresAt);
        const lifetime = expires - now();
        const url = new URL(session.url);
        if (
          !["https:", "http:"].includes(url.protocol) ||
          !Number.isFinite(lifetime) ||
          lifetime < 1000
        )
          throw new Error("Invalid session");
        onSession(session);
        expiry = expires;
        failures = 0;
        automaticStopped = false;
        onStatus({ state: "ready", expiresAt: session.expiresAt });
        // Refresh 20% before expiry, capped at one minute. Long timers are bounded.
        later(
          Math.min(
            2_000_000_000,
            Math.max(1000, lifetime - Math.min(60000, lifetime * 0.2)),
          ),
        );
      })
      .catch((error) => {
        if (stopped) return;
        failures++;
        const retryable =
          !(error instanceof SessionRequestError) || error.retryable;
        const retryIn =
          retryable && failures <= 3 ? 1000 * 2 ** (failures - 1) : null;
        automaticStopped = retryIn === null;
        const clearSession =
          error instanceof SessionRequestError && error.clearSession;
        if (clearSession) expiry = 0;
        onStatus({
          state: "error",
          retryIn,
          expired: now() >= expiry,
          clearSession,
        });
        if (retryIn !== null) later(retryIn);
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  }
  return {
    refresh,
    resume() {
      if (!stopped && !automaticStopped && now() >= expiry - 60000)
        return refresh();
      return Promise.resolve();
    },
    retry() {
      failures = 0;
      automaticStopped = false;
      return refresh();
    },
    stop() {
      stopped = true;
      clear();
    },
  };
}
