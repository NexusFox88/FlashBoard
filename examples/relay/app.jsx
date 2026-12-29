import { useRef, useState, useReducer, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Report } from "./report.jsx";
import {
  prices,
  models,
  workspaces,
  deliver,
  start,
  estimate,
  limit,
} from "./gateway.mjs";
import "./relay.css";

const shapes = {
  code: "m7 6-6 6 6 6m10-12 6 6-6 6m-3-15-4 18",
  send: "m5 4 14 8-14 8z",
  replay: "M3 4v6h6M3 10a9 9 0 1 1 2.6 8",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12M6 18 18 6",
  reset: "M5 8a8 8 0 1 1-1 7M5 3v5h5",
  arrow: "M5 19 19 5M7 5h12v12",
};
function Icon({ name }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill={name === "send" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={shapes[name]} />
    </svg>
  );
}
function Select({ label, options, value, onChange }) {
  return (
    <label className="select">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <Icon name="down" />
    </label>
  );
}
function Code({ text }) {
  const [label, set] = useState("Copy");
  const ref = useRef(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      set("Copied");
    } catch {
      const range = document.createRange();
      range.selectNodeContents(ref.current);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      set("Selected · copy manually");
    }
  }
  return (
    <div className="code">
      <button onClick={copy}>{label}</button>
      <pre ref={ref}>{text}</pre>
    </div>
  );
}
function Integration({ modal }) {
  return (
    <dialog ref={modal} aria-labelledby="integration-title">
      <div className="heading">
        <h2 id="integration-title">Add the report to React</h2>
        <button aria-label="Close" onClick={() => modal.current.close()}>
          <Icon name="close" />
        </button>
      </div>
      <p>
        Relay is a fictional gateway. The report runs the published FlashBoard
        React component. All events and prices are synthetic and stay in this
        tab.
      </p>
      <h3>1. Install the component</h3>
      <Code text={INSTALL} />
      <h3>2. Render your workspace’s events</h3>
      <Code text={REPORT_SOURCE} />
      <h3>3. Map one completed model call</h3>
      <Code
        text={
          'const rows = [{ id: "req_1", day: "28", model: "Swift",\n  input: 24000, output: 4000 }];\nconst prices = { Swift: { input: 2, output: 8 } };\n\n<Report workspace="demo" rows={rows} prices={prices} />'
        }
      />
      <h3>Or give your coding agent this task</h3>
      <Code
        text={
          "Use FlashBoard’s React usage dashboard in my existing app. Install the official component with the command below. Inspect our usage events and server-side workspace permissions first. Use a stable ID for each completed model call and historical rates in USD per million tokens. If rates vary for a model, ask how to version them before charting. Never put credentials in the browser. Test a duplicate delivery, a new call and a workspace switch.\n\n" +
          INSTALL
        }
      />
      <p>
        Prices are USD per million tokens. Resend the same event ID for a
        duplicate delivery. Give a new model call a new ID.
      </p>
      <p>
        In production, authorize each workspace on your server before returning
        rows. A React key only resets UI state.
      </p>
      <a
        href="https://nexusfox88.github.io/FlashBoard/templates/ai-usage/"
        target="_blank"
        rel="noreferrer"
      >
        Read the integration guide <Icon name="arrow" />
      </a>
    </dialog>
  );
}

const money = (n) => "$" + n.toFixed(2);
function Events({ rows, live = false }) {
  const seen = new Set();
  const history = rows
    .map((row) => {
      const duplicate = seen.has(row.id);
      seen.add(row.id);
      return { ...row, duplicate };
    })
    .reverse();
  const [all, show] = useState(false);
  return (
    <section className="log" aria-label="Delivery history">
      <div className="heading">
        <h2>Event log</h2>
        <span>All models · Newest first</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Request</th>
            <th>Model</th>
            <th className="wide">Date</th>
            <th className="wide">Tokens</th>
            {live && <th className="wide">Latency</th>}
            <th>Delivery</th>
            <th>Added</th>
          </tr>
        </thead>
        <tbody>
          {history.slice(0, all ? history.length : 5).map((row, i) => (
            <tr key={rows.length - i}>
              <td title={row.id}>{live ? row.id.slice(0, 8) : row.id}</td>
              <td title={row.model}>
                {live ? row.model.split(" · ")[0] : row.model}
              </td>
              <td className="wide">{live ? row.day : "Dec " + row.day}</td>
              <td className="wide">
                {(row.input + row.output).toLocaleString("en-US")}
              </td>
              {live && <td className="wide">{row.latency} ms</td>}
              <td>
                <span className={row.duplicate ? "duplicate" : "accepted"}>
                  {row.duplicate ? "Duplicate" : "Accepted"}
                </span>
              </td>
              <td>
                {live
                  ? liveCost(row)
                  : money(row.duplicate ? 0 : estimate(row))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 5 && (
        <button
          className="expand"
          aria-expanded={all}
          onClick={() => show(!all)}
        >
          {all ? "Show latest five" : "Show all " + rows.length + " events"}
        </button>
      )}
    </section>
  );
}
function App() {
  const [workspace, switchTo] = useState(workspaces[0]);
  const [model, pick] = useState(models[0]);
  const [state, dispatch] = useReducer(deliver, null, start);
  const [report, show] = useState(true);
  const modal = useRef(null);
  const { rows, count, last } = state[workspace];
  const row = rows.at(-1);
  const message =
    last === "replay"
      ? row.id + " already counted. No extra cost."
      : last === "request"
        ? row.id +
          " added " +
          (row.input + row.output).toLocaleString("en-US") +
          " tokens and " +
          money(estimate(row)) +
          "."
        : "Replay sends the last event again. Check if the total changes.";
  return (
    <>
      <header>
        <div className="frame line">
          <Brand />
          <span className="slash">/</span>
          <Select
            label="Sample workspace"
            options={workspaces}
            value={workspace}
            onChange={switchTo}
          />
          <span className="spacer" />
          <span className="sample">Synthetic data</span>
          <button
            className="integration"
            onClick={() => modal.current.showModal()}
          >
            <Icon name="code" />
            View code
          </button>
        </div>
      </header>
      <main className="frame">
        <div className="heading title">
          <div>
            <h1>Gateway usage</h1>
            <p>
              Dec 15 – 28, 2026 · USD estimates
              <span className="mobile-label"> · Synthetic</span>
            </p>
          </div>
          <div className="switch" role="group" aria-label="Compare views">
            {["Events only", "With FlashBoard"].map((v, i) => (
              <button
                key={v}
                aria-pressed={report === !!i}
                onClick={() => show(!!i)}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
        <div className="simulate">
          <div className="actions">
            <Select
              label="Simulated model"
              value={model}
              options={models}
              onChange={pick}
            />
            <button
              className="primary"
              disabled={count >= limit}
              onClick={() => dispatch({ kind: "request", workspace, model })}
            >
              <Icon name="send" />
              Simulate request
            </button>
            <button
              disabled={count >= limit}
              onClick={() => dispatch({ kind: "replay", workspace })}
            >
              <Icon name="replay" />
              Replay event
            </button>
          </div>
          <span role="status" className={last ? "result" : ""}>
            {count === limit
              ? "Sample limit reached. Reset to continue."
              : message}
          </span>
          <button
            aria-label="Reset workspace"
            title="Reset workspace"
            className="reset"
            onClick={() => dispatch({ kind: "reset", workspace })}
          >
            <Icon name="reset" />
          </button>
        </div>
        {report && (
          <Report
            key={workspace + count}
            workspace={workspace}
            rows={rows}
            prices={prices}
          />
        )}
        <Events key={workspace} rows={rows} />
        <footer>
          <a href="https://nexusfox88.github.io/FlashBoard/built-with-flashboard/">
            Run with PostgreSQL and AI SDK <Icon name="arrow" />
          </a>
          <a
            href="https://github.com/NexusFox88/FlashBoard"
            rel="noreferrer"
            target="_blank"
          >
            FlashBoard on GitHub <Icon name="arrow" />
          </a>
        </footer>
      </main>
      <Integration modal={modal} />
    </>
  );
}
function Brand() {
  return (
    <div className="brand">
      <svg aria-hidden="true" viewBox="0 0 34 30" width="31" height="28">
        <path fill="currentColor" d="M0 28 12 2h8L8 28zm12 0L24 2h8L20 28z" />
        <path fill="#08a184" d="m24 28 5-11 5 11z" />
      </svg>
      Relay
    </div>
  );
}
function liveCost(row) {
  const usd = (row.input * row.inRate + row.output * row.outRate) / 1e6;
  return row.duplicate || !usd ? "$0.00" : usd < 0.01 ? "<$0.01" : money(usd);
}
async function api(path, body = {}, onText) {
  const r = await fetch("/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.ok && path === "generate") {
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = "",
      pending = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw Error("Stream interrupted. Check usage before retrying.");
      const lines = (pending + value).split("\n");
      pending = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.error) throw Error(event.error);
        if (event.done) return { text };
        text += event.delta;
        onText(text);
      }
    }
  }
  const value = await r.json();
  if (!r.ok) throw Object.assign(new Error(value.error), { status: r.status });
  return value;
}
function Login({ refresh, notice }) {
  const [error, setError] = useState(notice);
  useEffect(() => setError(notice), [notice]);
  const [pending, setPending] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setPending(true);
    try {
      await api("login", Object.fromEntries(new FormData(event.currentTarget)));
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="auth">
      <form onSubmit={submit}>
        <Brand />
        <h1>Sign in to Relay</h1>
        <p>View usage across your workspaces.</p>
        <label>
          Username
          <input
            name="account"
            autoComplete="username"
            required
            placeholder="alex or sam"
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </button>
        <small>Local reference app · Built with FlashBoard</small>
      </form>
    </main>
  );
}
function Live() {
  const [data, set] = useState(undefined);
  const [notice, notify] = useState("");
  const epoch = useRef(0);
  async function refresh(workspace, clear = false) {
    const ticket = ++epoch.current;
    if (clear) set(undefined);
    try {
      const value = await api("usage", { workspace });
      if (ticket === epoch.current) {
        notify("");
        set(value);
      }
    } catch (e) {
      if (ticket === epoch.current) {
        notify(
          e.status === 401
            ? ""
            : e.status === 403
              ? "Workspace access revoked."
              : e.message,
        );
        set(null);
      }
    }
  }
  async function logout() {
    epoch.current++;
    set(undefined);
    try {
      await api("logout");
      notify("");
    } catch {
      notify("Sign out not confirmed. Retry when connected.");
    }
    set(null);
  }
  const workspace = data?.workspace;
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (!workspace) return;
    const sync = () => refresh(workspace);
    const timer = setInterval(sync, 4000);
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", sync);
    };
  }, [workspace]);
  if (data === undefined)
    return (
      <main className="auth" role="status">
        Opening Relay…
      </main>
    );
  if (!data) return <Login notice={notice} refresh={refresh} />;
  return (
    <Workspace
      key={data.account + workspace}
      data={data}
      logout={logout}
      change={(w) => refresh(w, true)}
      refresh={() => refresh(workspace)}
    />
  );
}
function Workspace({ data, logout, refresh, change }) {
  const { account, workspace, allowed, member, rows, prices, model, rates } =
    data;
  const owner = account === "alex",
    latest = rows.at(-1);
  const [busy, wait] = useState(""),
    [reply, result] = useState(""),
    [error, fail] = useState("");
  const [prompt, edit] = useState("Explain how a cache works in one sentence.");
  const [report, show] = useState(true);
  const dialog = useRef(null);
  const details = useRef(null);
  const [entry, inspect] = useState(null);
  async function perform(path, body) {
    fail("");
    wait(path);
    result("");
    try {
      const response = await api(path, { workspace, ...body }, result);
      await refresh();
      if (path === "generate") {
        dialog.current.close();
        result(response.text || "Usage recorded. No text returned.");
      }
      if (path === "replay")
        result("Delivery replayed. No new model call or extra charge.");
      if (path === "access")
        result(
          body.enabled ? "Sam has read access." : "Sam’s access was revoked.",
        );
    } catch (e) {
      result("");
      fail(e.message);
      if ([401, 403].includes(e.status)) await refresh();
    } finally {
      wait("");
    }
  }
  const duplicate =
    latest && rows.some((r, i) => i < rows.length - 1 && r.id === latest.id);
  return (
    <div className="live">
      <header>
        <div className="frame line">
          <Brand />
          <span className="slash">/</span>
          <Select
            label="Workspace"
            value={workspace}
            options={allowed}
            onChange={(w) => {
              if (!busy) change(w);
            }}
          />
          <span className="spacer" />
          <span className="sample">
            {owner ? "Alex · Owner" : "Sam · Viewer"}
          </span>
          <button onClick={logout}>Sign out</button>
        </div>
      </header>
      <main className="frame">
        <div className="heading title">
          <div>
            <h1>Gateway usage</h1>
            <p>{workspace} · All time · UTC · USD estimates</p>
          </div>
          <div className="switch">
            {["Event log", "Overview"].map((label, i) => (
              <button
                key={label}
                aria-pressed={report === !!i}
                onClick={() => show(!!i)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <section className="simulate">
          <div className="endpoint">
            <strong>{model}</strong>
            <p>
              ${rates[0]} in / ${rates[1]} out per million tokens
            </p>
          </div>
          {owner ? (
            <div className="actions">
              <button
                className="primary"
                disabled={!!busy}
                onClick={() => {
                  fail("");
                  dialog.current.showModal();
                }}
              >
                <Icon name="send" />
                New request
              </button>
              <button
                disabled={!latest || !!busy}
                onClick={() => perform("replay", { id: latest.id })}
              >
                <Icon name="replay" />
                Replay event
              </button>
            </div>
          ) : (
            <span>Read only</span>
          )}
        </section>
        {error && <p role="alert">{error}</p>}
        {reply && !busy && (
          <div className="response" role="status">
            <strong>{reply}</strong>
            {latest && (
              <p>
                {latest.input} in · {latest.output} out · {latest.latency} ms
              </p>
            )}
          </div>
        )}
        {rows.length === 0 ? (
          <section className="empty">
            <div className="bars" aria-hidden="true">
              {[24, 36, 29, 50, 42, 66, 52, 80, 69].map((v, i) => (
                <i key={i} style={{ height: v }} />
              ))}
            </div>
            <h2>No requests yet</h2>
            <p>
              {owner
                ? "Send your first prompt to see measured usage here."
                : "Completed requests will appear here."}
            </p>
          </section>
        ) : (
          <>
            {report && (
              <Report
                workspace={workspace}
                rows={[...rows].sort((a, b) => a.day.localeCompare(b.day))}
                prices={prices}
              />
            )}
            <Events rows={rows} live />
            <button
              className="inspect"
              onClick={() => {
                inspect({ ...latest, duplicate });
                details.current.showModal();
              }}
            >
              Inspect latest delivery <Icon name="arrow" />
            </button>
          </>
        )}
        {member !== null && (
          <section className="membership">
            <div>
              <strong>Sam · Viewer</strong>
              <p>{member ? "Can read Northstar usage" : "Access revoked"}</p>
            </div>
            <button
              disabled={!!busy}
              onClick={() => perform("access", { enabled: !member })}
            >
              {member ? "Revoke access" : "Restore access"}
            </button>
          </section>
        )}
        <footer>
          Relay · Built with FlashBoard{" "}
          <a href="https://nexusfox88.github.io/FlashBoard/built-with-flashboard/">
            Integration guide <Icon name="arrow" />
          </a>
        </footer>
      </main>
      <dialog
        ref={dialog}
        aria-label="New request"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            perform("generate", { id: crypto.randomUUID(), prompt });
          }}
        >
          <div className="heading">
            <h2>New request</h2>
            <button
              type="button"
              aria-label="Close"
              disabled={!!busy}
              onClick={() => dialog.current.close()}
            >
              <Icon name="close" />
            </button>
          </div>
          <label>
            Prompt
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => edit(e.target.value)}
              maxLength={600}
              required
            />
          </label>
          <p>
            Sent to {model} for {workspace}. Relay stores usage only. Your
            provider may retain text and charge for this call.
          </p>
          {reply && busy === "generate" && (
            <p aria-live="polite" className="response">
              {reply}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={!!busy || !prompt.trim()}>
            <Icon name="send" />
            {busy ? "Generating…" : "Send request"}
          </button>
        </form>
      </dialog>
      <dialog ref={details} aria-label="Delivery details">
        <div className="heading">
          <h2>Delivery details</h2>
          <button aria-label="Close" onClick={() => details.current.close()}>
            <Icon name="close" />
          </button>
        </div>
        {entry && (
          <>
            <p>{entry.id}</p>
            <h3>
              {entry.duplicate ? "Duplicate · $0.00 added" : "First delivery"}
            </h3>
            <p>
              ({entry.input} × ${entry.inRate} + {entry.output} × $
              {entry.outRate}) / 1,000,000 = $
              {(
                (entry.input * entry.inRate + entry.output * entry.outRate) /
                1e6
              ).toFixed(8)}{" "}
              estimated per call.
            </p>
          </>
        )}
      </dialog>
    </div>
  );
}
const root = document.getElementById("app");
createRoot(root).render(root.dataset.live ? <Live /> : <App />);
