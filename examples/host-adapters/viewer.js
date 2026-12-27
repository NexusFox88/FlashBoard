// Call on mount. Dispose on logout, route change or a change of identity.
export function mountReport(frame, onError, endpoint = "/reports/session") {
  const controller = new AbortController();
  const { signal } = controller;
  frame.removeAttribute("src");
  fetch(endpoint, {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
  })
    .then(async (response) => {
      if (!response.ok) throw Error();
      const { url } = await response.json();
      if (new URL(url).origin !== frame.dataset.renderer) throw Error();
      if (!signal.aborted) frame.src = url;
    })
    .catch(() => {
      if (!signal.aborted) onError();
    });
  return () => {
    controller.abort();
    frame.removeAttribute("src");
  };
}
