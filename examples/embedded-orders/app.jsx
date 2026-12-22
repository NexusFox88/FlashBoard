import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Chart } from "@flash_board/react";
import "@flash_board/react/styles.css";
import "./app.css";

async function request(path, body) {
  const response = await fetch("/session/" + path, { method: "POST", body });
  if (!response.ok)
    throw Error(
      response.status === 401
        ? "Sign in with a sample account."
        : "Session unavailable. Reload to retry.",
    );
  return response.json();
}
function App() {
  const [viewer, show] = useState(null);
  const [error, message] = useState("");
  const [busy, loading] = useState(false);
  async function change(action, body) {
    if (busy) return;
    loading(true);
    message("");
    show(null);
    try {
      if (action === "logout") {
        await request("logout");
        return;
      }
      if (action === "login" || action === "restrict")
        await request(action, body);
      const mode =
        action === "login"
          ? "iframe"
          : action === "restrict"
            ? viewer.mode
            : action;
      show({ ...(await request(mode)), mode });
    } catch (e) {
      message(e.message);
    } finally {
      loading(false);
    }
  }
  return (
    <>
      <header>
        <b>Orders</b>
        <small>Local sample · SQLite</small>
        {viewer && <button onClick={() => change("logout")}>Sign out</button>}
      </header>
      {error && <p role="alert">{error}</p>}
      {busy ? (
        <p role="status">Opening session…</p>
      ) : viewer ? (
        <>
          <h1>
            {viewer.tenant === "acme" ? "Acme" : "Beta"} ·{" "}
            {viewer.summary ? "Summary only" : "Order access"}
          </h1>
          <nav aria-label="Embedding mode">
            {["iframe", "chart"].map((mode) => (
              <button
                key={mode}
                aria-pressed={viewer.mode === mode}
                onClick={() => change(mode)}
              >
                {mode === "chart" ? "React chart" : "Dashboard iframe"}
              </button>
            ))}
            {!viewer.summary && (
              <button onClick={() => change("restrict")}>
                Restrict to summary
              </button>
            )}
          </nav>
          <p>
            Try US in Country with order access. Viewer sessions last five
            minutes. Select a view to start a fresh one.
          </p>
          {viewer.mode === "iframe" ? (
            <iframe
              title="Orders dashboard"
              referrerPolicy="no-referrer"
              src={viewer.url}
            />
          ) : (
            <Chart
              baseUrl={viewer.baseUrl}
              dashboardId={viewer.dashboardId}
              token={viewer.token}
              chartId="countries"
            />
          )}
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            change("login", new URLSearchParams(new FormData(e.currentTarget)));
          }}
        >
          <h1>Sign in to orders</h1>
          <p>
            Local demo accounts only. Use alex / sample-a for Acme or bea /
            sample-b for Beta.
          </p>
          <label>
            Username
            <input name="user" autoComplete="off" required />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              autoComplete="off"
              required
            />
          </label>
          <button>Sign in</button>
          <button type="button" onClick={() => change("iframe")}>
            Resume session
          </button>
        </form>
      )}
    </>
  );
}
createRoot(document.getElementById("app")).render(<App />);
