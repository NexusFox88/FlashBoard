import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer } from "recharts";
import { useAnalytics } from "@flash_board/sdk/headless";

import { connectRanking } from "./bearer.mjs";

// This page offers two separate host transports. Real apps need only one.
const bearer = new URLSearchParams(location.search).get("auth") !== "cookie";
let demoToken;
const number = (n) => Number(n).toLocaleString("en-US");

async function read(path, options) {
  const headers = new Headers(options?.headers);
  if (demoToken) headers.set("Authorization", "Bearer " + demoToken);
  const response = await fetch(path, {
    cache: "no-store",
    ...options,
    headers,
    credentials: bearer ? "omit" : "same-origin",
  });
  if (!response.ok)
    throw Object.assign(new Error("Request failed"), {
      status: response.status,
    });
  return response.json();
}

function useBearerRanking({ filters }) {
  const platform = filters[0]?.value ?? null;
  const [result, update] = useState(null);
  useEffect(() => {
    const view = connectRanking(
      read,
      (rows, loading = false) => update({ platform, rows, loading, error: "" }),
      (err) =>
        update({
          platform,
          rows: [],
          error: [401, 403].includes(err.status)
            ? "Access denied."
            : "Could not load report.",
        }),
    );
    view.select(platform);
    return view.cancel;
  }, [platform]);
  return result?.platform === platform
    ? result
    : { loading: true, rows: [], error: "" };
}
const useRanking = bearer ? useBearerRanking : useAnalytics;
function Dashboard({ viewerKey, onFailure }) {
  const [platform, choose] = useState(null);
  const [baseline, save] = useState(null);

  // Only the new leaderboard follows the platform selection.
  const view = useRanking({
    endpoint: "/report",
    viewerKey,
    chartId: "top_users",
    filters: platform ? [{ field: "platform", op: "eq", value: platform }] : [],
    refreshMs: 0,
  });

  // Keep the three original reads unchanged for comparison.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      read("/admin/engagement-stats", { signal }),
      read("/admin/reward-stats", { signal }),
      read("/admin/top-users", { signal }),
    ])
      .then(([{ platforms }, rewards, { top_users }]) => {
        if (!signal.aborted)
          save({
            platforms: platforms.map((p) => ({
              platform: p.platform,
              total_engagement: [
                "total_likes",
                "total_shares",
                "total_comments",
                "total_views",
              ].reduce((n, k) => n + Number(p[k] ?? 0), 0),
            })),
            rewards,
            global: top_users,
          });
      })
      .catch(() => {
        if (!signal.aborted) onFailure("Could not load the original reports.");
      });
    return () => controller.abort();
  }, [onFailure]);

  // A denied report must also remove the host's original data.
  useEffect(() => {
    if (view.error) onFailure(view.error);
  }, [view.error, onFailure]);
  if (view.error) return null;
  if (!baseline) return <p role="status">Loading reports…</p>;

  const { platforms, rewards, global } = baseline;
  const total = platforms.reduce((n, p) => n + p.total_engagement, 0);
  const globalRank = new Map(global.map((r, i) => [r.user_id, i + 1]));
  const matches =
    view.rows.length === global.length &&
    view.rows.every(
      (r, i) =>
        r.user_id === global[i].user_id &&
        r.total_engagement === global[i].total_engagement,
    );
  const bars = platforms.map((row) => ({
    ...row,
    fill:
      !platform || row.platform === platform ? "var(--blue)" : "var(--pale)",
  }));
  return (
    <div className="spread">
      <section aria-labelledby="overview">
        <h1 id="overview">Engagement</h1>
        <p className="total">{number(total)}</p>
        <p>Likes, shares, comments and views across all platforms</p>
        <div className="plot" aria-hidden="true">
          <ResponsiveContainer
            width="100%"
            height="100%"
            initialDimension={{ width: 320, height: 134 }}
          >
            <BarChart
              data={bars}
              margin={{ top: 6, right: 0, bottom: 0, left: 0 }}
              accessibilityLayer={false}
            >
              <CartesianGrid
                vertical={false}
                stroke="var(--rule)"
                strokeDasharray="3 4"
              />
              <Bar
                dataKey="total_engagement"
                maxBarSize={68}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
                cursor="pointer"
                onClick={({ payload }) => choose(payload.platform)}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div
          className="platforms"
          role="group"
          aria-label="Filter top users by platform"
        >
          {platforms.map((row) => (
            <button
              key={row.platform}
              aria-label={row.platform}
              aria-pressed={row.platform === platform}
              onClick={() => choose(row.platform)}
            >
              {row.platform}
              <strong>{number(row.total_engagement)}</strong>
            </button>
          ))}
        </div>
        <div className="controls">
          <button aria-pressed={!platform} onClick={() => choose(null)}>
            All platforms
          </button>
          <p>Pick a bar to rank users.</p>
        </div>
        <p className="rewards">
          {number(rewards.reduce((n, r) => n + Number(r.total_rewards), 0))}{" "}
          rewards issued across all platforms
        </p>
      </section>

      <section aria-labelledby="ranking">
        <div className="heading">
          <h2 id="ranking">Top 10 users</h2>
          <strong>{platform ?? "All platforms"}</strong>
        </div>
        <p role="status">
          {view.loading
            ? "Updating rankings…"
            : platform
              ? "Global rank comes from the original top 10."
              : matches
                ? "Matches the original global ranking."
                : "Differs from the original global ranking."}
        </p>
        <table
          data-testid="ranking"
          aria-labelledby="ranking"
          aria-busy={view.loading}
        >
          <thead>
            <tr>
              <th>Rank</th>
              <th>User</th>
              <th>Score</th>
              <th>Global</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map(({ user_id, total_engagement }, i) => (
              <tr
                key={user_id}
                className={globalRank.has(user_id) ? "" : "entrant"}
              >
                <td>{i + 1}</td>
                <th scope="row">{user_id}</th>
                <td data-score={total_engagement}>{total_engagement}</td>
                <td>{globalRank.get(user_id) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!view.loading && !view.rows.length && (
          <p>No users on this platform.</p>
        )}
        {platform && <p className="legend">— Outside the global top 10</p>}
      </section>
    </div>
  );
}

function App() {
  const [session, setSession] = useState(null);
  const [error, fail] = useState("");

  async function check(allowed) {
    // Unmount both views before changing the demo session.
    setSession(null);
    fail("");
    try {
      const next = await read(
        bearer && !demoToken ? "/session?demo=bearer" : "/session",
        allowed === undefined
          ? {}
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ allowed }),
            },
      );
      if (next.demoToken) demoToken = next.demoToken;
      setSession({ viewerKey: next.viewerKey, allowed: next.allowed });
    } catch {
      fail("Could not verify access.");
    }
  }
  useEffect(() => {
    check();
  }, []);

  return (
    <>
      <header>
        <span>
          <b>FlashBoard</b> Demo · {bearer ? "Bearer" : "Cookie"}
        </span>
        {session && (
          <button onClick={() => check(!session.allowed)}>
            {session.allowed ? "Revoke access" : "Restore access"}
          </button>
        )}
      </header>
      <main>
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <button onClick={() => check()}>Retry</button>
          </div>
        ) : !session ? (
          <p role="status">Checking access…</p>
        ) : !session.allowed ? (
          <p role="status">Access revoked. Reports are hidden.</p>
        ) : (
          <Dashboard
            key={session.viewerKey}
            viewerKey={session.viewerKey}
            onFailure={fail}
          />
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
