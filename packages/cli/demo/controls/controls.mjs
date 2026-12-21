import { createDashboard } from "./embed-events.mjs";
const el = (id) => document.getElementById(id);
const role = el("role"),
  form = el("filters"),
  market = el("market"),
  days = el("days"),
  apply = form.querySelector("button");
let board, session, expiry;
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
function message(text, error = false) {
  el("access").textContent = text;
  el("access").toggleAttribute("data-error", error);
}
const range = (month, count) => ({
  kind: "absolute",
  start: "2026-" + month + "-10",
  end: "2026-" + month + "-" + (10 + count),
});
function selection(market, count) {
  return {
    version: 1,
    filters: { market: market || null },
    dates: {
      window: {
        kind: "comparison",
        range: range("03", count),
        baseline: range("02", count),
      },
    },
  };
}
function sync(state) {
  const value = state.filters?.market ?? "";
  const period = state.dates?.window;
  const same = (a, b) =>
    a?.kind === b.kind && a.start === b.start && a.end === b.end;
  const count =
    period == null
      ? 1
      : [1, 2].find(
          (n) =>
            same(period.range, range("03", n)) &&
            same(period.baseline, range("02", n)),
        );
  const totals = session.reference[value + "-" + count];
  el("totals").hidden = !totals;
  if (!totals) {
    el("selection").textContent =
      "Custom selection. Apply a market and date preset above to compare source totals.";
    market.value = "";
    days.value = "1";
    return;
  }
  market.value = value;
  days.value = String(count);
  el("selection").textContent =
    (value || "All markets") +
    " · " +
    (count === 1 ? "10th" : "10th and 11th") +
    " · 2026";
  el("current").textContent = money.format(totals[0]);
  el("previous").textContent = money.format(totals[1]);
  el("delta").textContent =
    (totals[0] > totals[1] ? "+" : "") + money.format(totals[0] - totals[1]);
}
function clear() {
  clearTimeout(expiry);
  board?.destroy();
  board = undefined;
  session = undefined;
  el("totals").hidden = true;
  el("selection").textContent = "";
  el("hint").textContent = "";
  for (const id of ["trend", "fixed", "orders"]) el(id).textContent = "0";
  for (const id of ["current", "previous", "delta"]) el(id).textContent = "—";
  market.value = "";
  days.value = "1";
  apply.disabled = true;
}
async function switchRole() {
  clear();
  const visitor = role.value === "visitor";
  role.disabled = true;
  form.hidden = visitor;
  el("detail-count").hidden = visitor;
  message("Checking access…");
  try {
    const response = await fetch("/api/view/" + role.value, {
      method: "POST",
      cache: "no-store",
    });
    if (!response.ok) throw new Error();
    session = await response.json();
    if (session.detailDenied !== visitor) throw new Error();
    board = createDashboard({ frame: el("dashboard"), session });
    board.on("chart", (event) => {
      if (event.status === "error")
        message(
          "A chart failed. Retry in the dashboard or reload the page.",
          true,
        );
      if (
        event.status === "success" &&
        ["trend", "fixed", "orders"].includes(event.chartId)
      ) {
        const counter = el(event.chartId);
        counter.textContent = String(Number(counter.textContent) + 1);
      }
    });
    if (!visitor) board.on("stateChanged", sync);
    await board.ready();
    sync(visitor ? selection("", 1) : await board.getState());
    message(
      visitor
        ? "Visitor · Summary only. The server rejected a direct request for order details (403)."
        : "Finance · You can compare dates, view orders and download CSV.",
    );
    el("hint").textContent = visitor
      ? "Switch back to Finance to change filters."
      : "Change the market or dates. Only daily revenue should reload. US revenue stays at " +
        money.format(session.fixed) +
        ".";
    apply.disabled = visitor;
    expiry = setTimeout(
      () => {
        clear();
        message("This local session expired. Reload to start again.", true);
      },
      Math.max(0, Date.parse(session.expiresAt) - Date.now()),
    );
  } catch {
    clear();
    message(
      "Could not open the dashboard. Check the matching service and reload.",
      true,
    );
  } finally {
    role.disabled = false;
  }
}
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!board || apply.disabled) return;
  const current = board;
  apply.disabled = true;
  try {
    await current.setState(selection(market.value, Number(days.value)));
    const next = await current.getState();
    if (board === current) sync(next);
  } catch {
    if (board === current)
      message("Selection was not applied. Try another selection.", true);
  } finally {
    if (board === current) apply.disabled = false;
  }
});
role.addEventListener("change", switchRole);
switchRole();
