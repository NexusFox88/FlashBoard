// For a host that already sends a bearer token, keep its apiFetch helper.
// Create one loader per mounted view. Dispose it on logout or identity change.
export function connectRanking(apiFetch, display, onError) {
  let generation = 0;
  let active;
  function cancel(loading = false) {
    generation++;
    active?.abort();
    display([], loading);
  }
  async function select(platform) {
    cancel(true);
    const current = generation;
    active = new AbortController();
    try {
      const result = await apiFetch("/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: active.signal,
        body: JSON.stringify({
          chartId: "top_users",
          filters: platform
            ? [{ field: "platform", op: "eq", value: platform }]
            : [],
        }),
      });
      if (current === generation) display(result.charts[0].data.rows);
    } catch (error) {
      if (current === generation) {
        display([]);
        onError(error);
      }
    }
  }
  return { select, cancel };
}
