// The list comes from the current portal user's Jira session, never from invoke payload.
export function check(condition, message = "Invalid report data") {
  if (!condition) throw new Error(message);
}
export function id(value) {
  check(
    /^[1-9]\d{0,18}$/.test(String(value)) &&
      ["number", "string"].includes(typeof value),
  );
  return String(value);
}
export const labels = {
  met: "Met",
  missed: "Missed",
  running: "Running",
  paused: "Paused",
  overdue: "Overdue",
  unmeasured: "No cycle",
  unavailable: "Not synced",
};
export async function post(fetcher, origin, path, token, data, viewer = false) {
  check(
    token &&
      new URL(origin).origin === origin &&
      (origin.startsWith("https://") ||
        /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)),
  );
  const response = await fetcher(origin + "/api/" + path, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
      ...(viewer ? { Origin: origin } : {}),
    },
    body: JSON.stringify(data),
  });
  check(response.ok, "FlashBoard returned HTTP " + response.status);
  return response.json();
}

async function visible(desk, page) {
  const requests = new Map();
  let start = 0;
  for (let i = 0; i < 8; ++i) {
    const data = await page(desk, start, Math.min(50, 100 - start));
    check(
      data.start === start &&
        Array.isArray(data.values) &&
        data.values.length <= 100 - start &&
        typeof data.isLastPage === "boolean",
    );
    for (const item of data.values) {
      const issue = id(item.issueId);
      const created = item.createdDate?.epochMillis;
      check(
        id(item.serviceDeskId) === desk &&
          /^[A-Z][A-Z0-9_]*-\d+$/.test(item.issueKey) &&
          Number.isSafeInteger(created),
      );
      requests.set(issue, { key: item.issueKey, created });
    }
    start += data.values.length;
    if (data.isLastPage || start === 100)
      return { requests, limited: !data.isLastPage };
    check(data.values.length);
  }
  throw new Error("Request pagination incomplete");
}

export async function report({
  context,
  page,
  fetcher,
  config,
  token,
  now = Date.now(),
}) {
  const { cloud, desk, sla, board, origin, name, site } = config;
  check(
    context?.installContext === "ari:cloud:jira::site/" + cloud &&
      (!context.cloudId || context.cloudId === cloud) &&
      typeof context.accountId === "string" &&
      context.accountId.trim() &&
      context.accountId !== "unidentified" &&
      context.accountType !== "anonymous",
  );
  check(
    typeof board === "string" &&
      /^[a-zA-Z0-9_-]+$/.test(board) &&
      id(sla) === sla &&
      id(desk) === desk,
  );
  const { requests, limited } = await visible(desk, page);
  const result = { name, limited, desk, site, asOf: null, rows: [] };
  if (!requests.size) return result;
  const route = "dashboards/" + board;
  const session = await post(fetcher, origin, route + "/embed", token, {
    expiresIn: 60,
    allowedOrigins: [origin],
    permissions: { exportCsv: false },
    rowFilters: [
      { field: "cloud", op: "eq", value: cloud },
      { field: "desk", op: "eq", value: desk },
      { field: "sla", op: "eq", value: sla },
      { field: "issue", op: "in", value: [...requests.keys()] },
      { field: "snapshot", op: "gte", value: now - 3600000 },
    ],
  });
  const { rows } = await post(
    fetcher,
    origin,
    route + "/charts/cycles/query",
    session.token,
    {},
    true,
  );
  const seen = new Map();
  for (const row of rows) {
    check(
      requests.has(row.issue) &&
        !seen.has(row.issue) &&
        Object.hasOwn(labels, row.outcome) &&
        Number.isSafeInteger(row.snapshot) &&
        row.snapshot >= now - 3600000 &&
        row.snapshot <= now + 60000 &&
        (!result.asOf || result.asOf === row.snapshot) &&
        row.tickets === 1,
    );
    result.asOf = row.snapshot;
    seen.set(row.issue, row.outcome);
  }
  result.rows = Array.from(requests, ([issue, request]) => ({
    ...request,
    outcome: seen.get(issue) ?? "unavailable",
  }));
  return result;
}
