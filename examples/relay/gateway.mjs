// Fictional USD per million tokens, stable for the entire demo.
export const prices = {
  Swift: { input: 2, output: 8 },
  Cobalt: { input: 5, output: 20 },
  Ember: { input: 1, output: 4 },
};
export const models = Object.keys(prices);
export const workspaces = ["Northstar", "Juniper"];
export const limit = 100;

// A workspace has its own delivery stream. The raw log includes duplicates.
function seed(workspace) {
  const counts = [5, 7, 6, 10, 8, 5, 4, 7, 11, 8, 12, 10, 14, 9];
  const rows = [];
  for (const [index, n] of counts.entries()) {
    const count = workspace === workspaces[0] ? n : Math.ceil(n / 3);
    for (let i = 0; i < count; i++) {
      const j = rows.length;
      rows.push({
        id: "req_" + String(4200 + j),
        day: String(15 + index),
        model: models[(i + index) % models.length],
        input: 10000 + ((j * 7) % 5) * 10000,
        output: 2500 + ((j * 3) % 4) * 2500,
      });
    }
  }
  return { rows, count: 0, last: null };
}

export function start() {
  return Object.fromEntries(workspaces.map((w) => [w, seed(w)]));
}

export function deliver(state, { workspace, kind, model }) {
  if (!workspaces.includes(workspace)) throw Error("Unknown workspace");
  const stream = state[workspace];
  if (kind === "reset") return { ...state, [workspace]: seed(workspace) };
  if (stream.count >= limit) throw Error("Reset this sample to continue.");
  if (kind !== "request" && kind !== "replay") throw Error("Unknown operation");
  if (kind === "request" && !models.includes(model))
    throw Error("Unknown model");
  const row =
    kind === "replay"
      ? stream.rows.at(-1)
      : {
          id: "req_" + String(4200 + stream.rows.length),
          day: "28",
          model,
          input: 24000,
          output: 4000,
        };
  return {
    ...state,
    [workspace]: {
      rows: [...stream.rows, row],
      count: stream.count + 1,
      last: kind,
    },
  };
}

export function estimate(row) {
  const rate = prices[row.model];
  return (row.input * rate.input + row.output * rate.output) / 1000000;
}
