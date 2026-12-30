import { labels } from "../src/report.mjs";

const day = 86400000;
const date = (ms) => new Date(ms).toISOString().slice(0, 10);
const el = (selector) => document.querySelector(selector);
const group = (outcome) =>
  outcome === "met"
    ? 0
    : outcome === "missed"
      ? 1
      : ["running", "paused", "overdue"].includes(outcome)
        ? 2
        : 3;

function draw(rows, start, days) {
  const count = days === 7 ? 7 : 6;
  const span = (days / count) * day;
  const bins = Array.from({ length: count }, () => [0, 0, 0, 0]);
  rows.forEach(
    (row) =>
      bins[Math.floor((row.created - start) / span)][group(row.outcome)]++,
  );
  const peak = Math.max(1, ...bins.map((bin) => bin.reduce((a, b) => a + b)));
  const chart = el("#trend");
  chart.replaceChildren();
  bins.forEach((bin, i) => {
    const column = document.createElement("div");
    const label = date(start + i * span).slice(5);
    const total = bin.reduce((a, b) => a + b);
    const desc =
      label +
      " – " +
      date(start + (i + 1) * span - 1).slice(5) +
      ": " +
      bin[0] +
      " met, " +
      bin[1] +
      " missed, " +
      bin[2] +
      " in progress, " +
      bin[3] +
      " no result";
    column.title = desc;
    column.setAttribute("role", "img");
    column.setAttribute("aria-label", desc);
    column.append(String(total));
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 32 58");
    let y = 58;
    bin.forEach((n, index) => {
      const rect = document.createElementNS(svg.namespaceURI, "rect");
      y -= (n * 58) / peak;
      rect.setAttribute("y", String(y));
      rect.setAttribute("height", String((n * 58) / peak));
      rect.setAttribute("width", "32");
      rect.setAttribute("class", "g" + index);
      svg.append(rect);
    });
    column.append(svg, label);
    chart.append(column);
  });
}

export function mount(load, open) {
  const filter = el("#filter"),
    period = el("#days"),
    report = el("#report"),
    note = el("#note");
  for (const [value, name] of Object.entries(labels))
    filter.add(new Option(name, value));
  let view,
    generation = 0;
  function render() {
    const days = Number(period.value);
    const end = (Math.floor(Date.now() / day) + 1) * day,
      start = end - days * day;
    const rows = view.rows
      .filter((row) => row.created >= start && row.created < end)
      .sort((a, b) => b.created - a.created);
    const counts = [0, 0, 0, 0];
    rows.forEach((row) => counts[group(row.outcome)]++);
    const [met, missed, active, unknown] = counts,
      completed = met + missed;
    el("#rate").textContent = completed
      ? ((100 * met) / completed).toLocaleString("en", {
          maximumFractionDigits: 1,
        }) + "%"
      : "—";
    el("#missed").textContent = missed;
    el("#active").textContent = active;
    el("#detail").textContent =
      `${met} of ${completed} completed targets met. ${rows.filter((row) => row.outcome === "overdue").length} overdue now. ${unknown} without a result.`;
    el("#scope").textContent =
      (view.limited
        ? "Limited to the 100 most recently active requests. "
        : "") +
      date(start) +
      " – " +
      date(end - 1) +
      " UTC · " +
      rows.length +
      " requests";
    draw(rows, start, days);
    const selected = rows.filter(
      (row) => filter.value === "all" || row.outcome === filter.value,
    );
    el("#count").textContent = selected.length + " of " + rows.length;
    el("#empty").hidden = selected.length > 0;
    el("#export").disabled = !selected.length;
    el("tbody").replaceChildren(
      ...selected.map((row) => {
        const tr = document.createElement("tr");
        const link = document.createElement("button");
        link.textContent = row.key;
        link.onclick = () =>
          open(
            view.site +
              "/servicedesk/customer/portal/" +
              view.desk +
              "/" +
              row.key,
          );
        tr.insertCell().append(link);
        tr.insertCell().textContent = date(row.created);
        const cell = tr.insertCell();
        cell.textContent = labels[row.outcome];
        cell.className = row.outcome;
        return tr;
      }),
    );
    return selected;
  }
  function clear() {
    generation++;
    view = null;
    report.hidden = true;
    for (const node of report.querySelectorAll(
      "tbody,#trend,strong,#scope,#detail,#count",
    ))
      node.replaceChildren();
    el("h1").textContent = "My service report";
  }
  async function refresh(download = false) {
    clear();
    const run = generation;
    note.textContent = "Checking access…";
    try {
      const result = await load();
      if (run !== generation) return;
      if (!result || result.error) throw new Error();
      view = result;
      el("h1").textContent = view.name;
      note.textContent = !view.rows.length
        ? "No visible requests for this service desk."
        : view.asOf
          ? "SLA snapshot · " +
            new Date(view.asOf).toISOString().slice(0, 16).replace("T", " ") +
            " UTC"
          : "No recent SLA snapshot for these requests. Check with your service team.";
      if (!view.rows.length) return;
      const rows = render();
      report.hidden = false;
      if (download && rows.length) {
        const csv = [
          "Request,Created UTC,SLA",
          ...rows.map((row) =>
            [row.key, date(row.created), labels[row.outcome]].join(","),
          ),
        ].join("\r\n");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
        a.download = "service-report.csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      }
    } catch {
      if (run !== generation) return;
      clear();
      note.textContent =
        "Report unavailable. Check portal access and try Refresh.";
    }
  }
  filter.onchange = period.onchange = () => {
    if (view) render();
  };
  el("#refresh").onclick = () => refresh();
  el("#export").onclick = () => refresh(true);
  setInterval(() => {
    if (view && !document.hidden) refresh();
  }, 60000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clear();
      note.textContent = "Paused";
    } else refresh();
  });
  return refresh();
}
