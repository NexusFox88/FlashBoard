import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@flash_board/client";
import { connectParent, prepareBookmark } from "./embed-controls.js";
import { DashboardView, EmbeddedDashboard } from "@flash_board/react";
import {
  dashboardInputSchema,
  type Dashboard,
  type Dataset,
  type Connection,
  type Catalog,
  type EmbedSession,
} from "@flash_board/schema";
import "@flash_board/react/styles.css";
import "./style.css";
import {
  createEmbedNotifier,
  readNotificationTarget,
} from "./embed-notifications.js";
function example(dataset: Dataset) {
  const country = dataset.columns.includes("country"),
    revenue = dataset.columns.includes("revenue"),
    month = dataset.columns.includes("month");
  return {
    title: `${dataset.name} overview`,
    description:
      "Explore your connected dataset. Select a chart to inspect the underlying result.",
    filters: country
      ? [{ field: "country", label: "Country", type: "text" }]
      : [],
    charts: [
      {
        id: "total",
        title: "Total records",
        type: "metric",
        query: {
          datasetId: dataset.id,
          metrics: [{ op: "count", as: "records" }],
        },
        y: "records",
      },
      ...(country
        ? [
            {
              id: "by-country",
              title: "Records by country",
              type: "bar",
              query: {
                datasetId: dataset.id,
                dimensions: ["country"],
                metrics: [{ op: "count", as: "records" }],
                orderBy: [{ field: "records", direction: "desc" }],
              },
              x: "country",
              y: "records",
            },
          ]
        : []),
      ...(revenue && month
        ? [
            {
              id: "monthly-revenue",
              title: "Monthly revenue",
              type: "line",
              query: {
                datasetId: dataset.id,
                dimensions: ["month"],
                metrics: [{ op: "sum", field: "revenue", as: "revenue" }],
                orderBy: [{ field: "month", direction: "asc" }],
              },
              x: "month",
              y: "revenue",
            },
          ]
        : []),
      {
        id: "records",
        title: "Dataset records",
        type: "table",
        query: {
          datasetId: dataset.id,
          dimensions: dataset.columns.slice(0, 8),
          limit: 100,
        },
      },
    ],
  };
}
const format = (v: unknown) => JSON.stringify(v, null, 2);
function Studio() {
  const [token, setToken] = useState(""),
    [connected, setConnected] = useState(false),
    [tab, setTab] = useState("Overview"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const client = useMemo(() => createClient({ baseUrl: "", token }), [token]);
  const [connections, setConnections] = useState<Connection[]>([]),
    [datasets, setDatasets] = useState<Dataset[]>([]),
    [dashboards, setDashboards] = useState<Dashboard[]>([]),
    [dashboard, setDashboard] = useState<Dashboard>();
  const [name, setName] = useState(""),
    [connectionString, setConnectionString] = useState(""),
    [connectionId, setConnectionId] = useState(""),
    [catalog, setCatalog] = useState<Catalog>(),
    [tableKey, setTableKey] = useState(""),
    [datasetName, setDatasetName] = useState(""),
    [columns, setColumns] = useState<string[]>([]);
  const [editor, setEditor] = useState(""),
    [origins, setOrigins] = useState(window.location.origin),
    [rowFilters, setRowFilters] = useState("[]"),
    [embed, setEmbed] = useState<EmbedSession>();
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    const [c, d, b] = await Promise.all([
      client.listConnections(),
      client.listDatasets(),
      client.listDashboards(),
    ]);
    setConnections(c);
    setDatasets(d);
    setDashboards(b);
    setConnected(true);
  }
  function load(d: Dashboard) {
    setDashboard(d);
    const { id, createdAt, updatedAt, ...definition } = d;
    setEditor(format(definition));
    setEmbed(undefined);
    setTab("Overview");
  }
  const selectedTable = catalog?.tables.find(
    (t) => `${t.schema}.${t.name}` === tableKey,
  );
  return (
    <div className="studio">
      <aside className="sidebar">
        <a className="brand" href="/">
          <img src="/logo.svg" alt="FlashBoard" width="1160" height="190" />
        </a>
        <div className="workspace">
          <span className="workspace-icon">F</span>
          <span>
            Local workspace<small>DEVELOPER EDITION</small>
          </span>
          <span className="chevrons">⌘</span>
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav>
          {[
            ["Overview", "◫"],
            ["Data sources", "▤"],
            ["Dashboard JSON", "⌘"],
            ["Embed", "↗"],
          ].map(([label, icon]) => (
            <button
              key={label}
              className={tab === label ? "active" : ""}
              onClick={() => setTab(label)}
            >
              <span>{icon}</span>
              {label}
              {tab === label && <i />}
            </button>
          ))}
        </nav>
        <div className="saved-list">
          <div className="nav-label">
            YOUR DASHBOARDS <span>{dashboards.length}</span>
          </div>
          {dashboards.length ? (
            dashboards.map((d) => (
              <button
                key={d.id}
                onClick={() => load(d)}
                className={dashboard?.id === d.id ? "selected" : ""}
              >
                <span>◫</span>
                {d.title}
              </button>
            ))
          ) : (
            <p>Saved dashboards appear here.</p>
          )}
        </div>
        <div className="sidebar-bottom">
          <span className="small-symbol">⌁</span>
          <div>
            Built for your agents
            <small>Structured data. Your application.</small>
          </div>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <div>
            Workspace <span>/</span> <strong>{tab}</strong>
          </div>
          <span className="local-badge">
            <i />
            {connected ? "API connected" : "Local development"}
          </span>
        </header>
        <div className="content">
          <div className="page-heading">
            <div>
              <span className="overline">DASHBOARD STUDIO</span>
              <h1>
                {tab === "Overview"
                  ? "Your data, in focus."
                  : tab === "Data sources"
                    ? "Start with your source."
                    : tab === "Dashboard JSON"
                      ? "A dashboard, defined."
                      : "Ready for your application."}
              </h1>
              <p>
                {tab === "Overview"
                  ? "Turn connected data into a clear, interactive view."
                  : tab === "Data sources"
                    ? "Connect a data source and choose the data your dashboards can access."
                    : tab === "Dashboard JSON"
                      ? "A portable specification your coding agent can create and maintain."
                      : "Create a scoped, short-lived session for your dashboard."}
              </p>
            </div>
            {tab === "Overview" && (
              <button
                className="button primary"
                onClick={() =>
                  setTab(datasets.length ? "Dashboard JSON" : "Data sources")
                }
              >
                ＋ Create dashboard
              </button>
            )}
          </div>
          {!connected && (
            <form
              className="auth-panel"
              onSubmit={(e) => {
                e.preventDefault();
                void act(refresh);
              }}
            >
              <div className="auth-icon">↗</div>
              <div>
                <h3>Connect to your local API</h3>
                <p>
                  Enter the server's admin token to load your workspace. Kept in
                  memory for this session.
                </p>
              </div>
              <input
                aria-label="Admin token"
                type="password"
                autoComplete="off"
                placeholder="Admin token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                required
              />
              <button className="button primary" disabled={busy}>
                Connect
              </button>
            </form>
          )}
          {error && (
            <div className="message error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="message success" role="status">
              {notice}
            </div>
          )}
          {busy && (
            <div className="working" role="status">
              Working with your API…
            </div>
          )}
          {tab === "Overview" && (
            <>
              {dashboard ? (
                <section className="preview">
                  <div className="section-line">
                    <span>PREVIEW</span>
                    <button
                      className="text-button"
                      onClick={() => setTab("Dashboard JSON")}
                    >
                      Edit specification ↗
                    </button>
                  </div>
                  <DashboardView dashboard={dashboard} client={client} />
                </section>
              ) : (
                <section className="welcome">
                  <div className="empty-art" aria-hidden="true">
                    <div className="art-chart">
                      <span />
                      <span />
                      <span />
                      <span />
                      <span />
                    </div>
                    <div className="art-line" />
                    <div className="art-pill">Your next insight</div>
                  </div>
                  <span className="overline">FROM DATABASE TO DASHBOARD</span>
                  <h2>A clear view starts here.</h2>
                  <p>
                    Connect a source, define your dashboard,
                    <br />
                    and bring live insights into your product.
                  </p>
                  <button
                    className="button primary"
                    onClick={() => setTab("Data sources")}
                  >
                    Connect a data source <span>↗</span>
                  </button>
                  <span className="empty-footnote">
                    Your database · React · Your coding agent
                  </span>
                </section>
              )}
              <div className="workflow">
                <div>
                  <span>01</span>
                  <h3>Connect your data</h3>
                  <p>
                    Register the tables and columns
                    <br />
                    your dashboards should explore.
                  </p>
                </div>
                <div>
                  <span>02</span>
                  <h3>Define the view</h3>
                  <p>
                    Create charts and filters with a<br />
                    simple, agent-friendly JSON spec.
                  </p>
                </div>
                <div>
                  <span>03</span>
                  <h3>Make it yours</h3>
                  <p>
                    Preview, interact, and embed
                    <br />
                    directly into your application.
                  </p>
                </div>
              </div>
            </>
          )}
          {tab === "Data sources" && (
            <div className="setup-grid">
              <section className="panel">
                <div className="panel-number">01 / CONNECTION</div>
                <h2>Connect a data source</h2>
                <p className="muted">
                  Credentials are encrypted by the server and never returned by
                  the API.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act(async () => {
                      const c = await client.createConnection({
                        name,
                        connectionString,
                      });
                      setConnectionString("");
                      setConnectionId(c.id);
                      await refresh();
                      setNotice(
                        "Connection saved. Test it, then browse its catalog.",
                      );
                    });
                  }}
                >
                  <label>
                    Connection name
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Analytics database"
                      required
                    />
                  </label>
                  <label>
                    Connection string
                    <input
                      type="password"
                      autoComplete="off"
                      value={connectionString}
                      onChange={(e) => setConnectionString(e.target.value)}
                      placeholder="postgresql://… or duckdb:///path/to/analytics.duckdb"
                      required
                    />
                  </label>
                  <button
                    className="button primary"
                    disabled={!connected || busy}
                  >
                    Save connection
                  </button>
                </form>
                <div className="divider" />
                <label>
                  Saved connection
                  <select
                    value={connectionId}
                    onChange={(e) => {
                      setConnectionId(e.target.value);
                      setCatalog(undefined);
                      setTableKey("");
                      setColumns([]);
                    }}
                  >
                    <option value="">Choose a connection</option>
                    {connections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="button-row">
                  <button
                    className="button"
                    disabled={!connectionId || busy}
                    onClick={() =>
                      void act(async () => {
                        await client.testConnection(connectionId);
                        setNotice("Connection test passed.");
                      })
                    }
                  >
                    Test connection
                  </button>
                  <button
                    className="button"
                    disabled={!connectionId || busy}
                    onClick={() =>
                      void act(async () => {
                        setCatalog(await client.catalog(connectionId));
                        setTableKey("");
                        setColumns([]);
                      })
                    }
                  >
                    Browse catalog ↗
                  </button>
                </div>
              </section>
              <section className="panel">
                <div className="panel-number">02 / DATASET</div>
                <h2>Choose what to explore</h2>
                <p className="muted">
                  Only registered columns can be queried by a dashboard.
                </p>
                {catalog ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act(async () => {
                        if (!selectedTable) return;
                        const d = await client.createDataset({
                          name: datasetName || selectedTable.name,
                          connectionId,
                          schema: selectedTable.schema,
                          table: selectedTable.name,
                          columns,
                        });
                        await refresh();
                        setDashboard(undefined);
                        setEditor(format(example(d)));
                        setNotice(
                          "Dataset registered. Your starter specification is ready.",
                        );
                        setTab("Dashboard JSON");
                      });
                    }}
                  >
                    <label>
                      Table
                      <select
                        value={tableKey}
                        onChange={(e) => {
                          const table = catalog.tables.find(
                            (t) => `${t.schema}.${t.name}` === e.target.value,
                          );
                          setTableKey(e.target.value);
                          setColumns(table?.columns.map((c) => c.name) ?? []);
                          setDatasetName(table?.name ?? "");
                        }}
                        required
                      >
                        <option value="">Choose a table</option>
                        {catalog.tables.map((t) => (
                          <option key={`${t.schema}.${t.name}`}>
                            {t.schema}.{t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Dataset name
                      <input
                        value={datasetName}
                        onChange={(e) => setDatasetName(e.target.value)}
                        required
                      />
                    </label>
                    {selectedTable && (
                      <fieldset>
                        <legend>Allowed columns</legend>
                        {selectedTable.columns.map((c) => (
                          <label className="checkbox" key={c.name}>
                            <input
                              type="checkbox"
                              checked={columns.includes(c.name)}
                              onChange={(e) =>
                                setColumns((v) =>
                                  e.target.checked
                                    ? [...v, c.name]
                                    : v.filter((x) => x !== c.name),
                                )
                              }
                            />
                            {c.name}
                            <small>{c.type}</small>
                          </label>
                        ))}
                      </fieldset>
                    )}
                    <button
                      className="button primary"
                      disabled={busy || !columns.length}
                    >
                      Register dataset
                    </button>
                  </form>
                ) : (
                  <div className="panel-empty">
                    Browse a connection's catalog
                    <br />
                    to select a table and its columns.
                  </div>
                )}
              </section>
              <section className="panel full-width">
                <h2>
                  Registered datasets{" "}
                  <span className="count">{datasets.length}</span>
                </h2>
                {datasets.length ? (
                  <div className="dataset-list">
                    {datasets.map((d) => (
                      <div key={d.id}>
                        <span className="dataset-icon">▤</span>
                        <div>
                          <strong>{d.name}</strong>
                          <small>
                            {d.sql ? "SQL dataset" : `${d.schema}.${d.table}`} ·{" "}
                            {d.columns.length} columns
                          </small>
                        </div>
                        <button
                          className="button"
                          onClick={() => {
                            setDashboard(undefined);
                            setEmbed(undefined);
                            setEditor(format(example(d)));
                            setTab("Dashboard JSON");
                          }}
                        >
                          Use dataset ↗
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted">No datasets registered yet.</p>
                )}
              </section>
            </div>
          )}
          {tab === "Dashboard JSON" && (
            <section className="panel editor-panel">
              <div className="editor-toolbar">
                <div>
                  <span className="panel-number">DASHBOARD SPECIFICATION</span>
                  <h2>{dashboard ? "Edit dashboard" : "Create dashboard"}</h2>
                </div>
                <select
                  aria-label="Starter dataset"
                  defaultValue=""
                  onChange={(e) => {
                    const d = datasets.find((d) => d.id === e.target.value);
                    if (d) {
                      setDashboard(undefined);
                      setEmbed(undefined);
                      setEditor(format(example(d)));
                    }
                  }}
                >
                  <option value="">Start from a dataset</option>
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="muted">
                Use registered dataset IDs. Saved specifications power both the
                preview and the embedded dashboard.
              </p>
              <textarea
                className="json-editor"
                aria-label="Dashboard JSON"
                spellCheck={false}
                placeholder={
                  '{\n  "title": "My dashboard",\n  "charts": [...]\n}'
                }
                value={editor}
                onChange={(e) => setEditor(e.target.value)}
              />
              <div className="editor-footer">
                <span>JSON · Validated against the dashboard schema</span>
                <div className="button-row">
                  <button
                    className="button"
                    disabled={!editor || busy}
                    onClick={() =>
                      void act(async () => {
                        dashboardInputSchema.parse(JSON.parse(editor));
                        setNotice("Specification is valid.");
                      })
                    }
                  >
                    Validate JSON
                  </button>
                  <button
                    className="button primary"
                    disabled={!connected || !editor || busy}
                    onClick={() =>
                      void act(async () => {
                        const input = dashboardInputSchema.parse(
                          JSON.parse(editor),
                        );
                        const saved = dashboard
                          ? await client.updateDashboard(dashboard.id, input, {
                              expectedRevision: dashboard.updatedAt,
                            })
                          : await client.createDashboard(input);
                        await refresh();
                        load(saved);
                        setNotice(
                          "Dashboard saved. Preview queries your connected dataset.",
                        );
                      })
                    }
                  >
                    {dashboard ? "Save changes" : "Create dashboard"} ↗
                  </button>
                </div>
              </div>
            </section>
          )}
          {tab === "Embed" && (
            <section className="panel embed-panel">
              <span className="panel-number">SCOPED ACCESS</span>
              <h2>Bring your dashboard along.</h2>
              <p className="muted">
                Each session grants read-only access to one dashboard for 15
                minutes.
              </p>
              {dashboard ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act(async () =>
                      setEmbed(
                        await client.createEmbed(dashboard.id, {
                          allowedOrigins: origins
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean),
                          rowFilters: JSON.parse(rowFilters),
                          expiresIn: 900,
                        }),
                      ),
                    );
                  }}
                >
                  <label>
                    Dashboard
                    <input readOnly value={dashboard.title} />
                  </label>
                  <label>
                    Allowed origins{" "}
                    <small>
                      Comma separated. Include the dashboard app's origin for
                      iframe API requests.
                    </small>
                    <input
                      value={origins}
                      onChange={(e) => setOrigins(e.target.value)}
                      required
                      placeholder="https://your-app.example"
                    />
                  </label>
                  <label>
                    Row restrictions{" "}
                    <small>
                      JSON filters enforced by the server on every chart.
                    </small>
                    <textarea
                      aria-label="Row restrictions"
                      className="small-json"
                      value={rowFilters}
                      onChange={(e) => setRowFilters(e.target.value)}
                      spellCheck={false}
                    />
                  </label>
                  <button className="button primary" disabled={busy}>
                    Create embed session ↗
                  </button>
                </form>
              ) : (
                <div className="panel-empty">
                  Load or create a dashboard first.
                  <button
                    className="button"
                    onClick={() => setTab("Dashboard JSON")}
                  >
                    Create dashboard
                  </button>
                </div>
              )}
              {embed && (
                <div className="embed-result">
                  <div className="section-line">
                    <span>IFRAME INTEGRATION</span>
                    <a href={embed.url} target="_blank" rel="noreferrer">
                      Open embed ↗
                    </a>
                  </div>
                  <p className="muted">
                    Expires {new Date(embed.expiresAt).toLocaleString()}. Treat
                    the link as a temporary access credential.
                  </p>
                  <textarea
                    aria-label="Iframe snippet"
                    className="small-json"
                    readOnly
                    value={`<iframe\n  src="${embed.url.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"\n  title="Flashboard dashboard"\n  width="100%" height="720"\n  style="border:0;border-radius:8px"\n></iframe>`}
                  />
                  <button
                    className="button"
                    onClick={() =>
                      void act(async () => {
                        await navigator.clipboard.writeText(
                          `<iframe src="${embed.url.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}" title="Flashboard dashboard" width="100%" height="720" style="border:0;border-radius:8px"></iframe>`,
                        );
                        setNotice("Iframe snippet copied.");
                      })
                    }
                  >
                    Copy snippet
                  </button>
                </div>
              )}
            </section>
          )}
          <footer className="page-footer">
            <span>
              flashboard <span> / </span> Agent-native analytics
            </span>
            <span>Built on your data. Designed for your product.</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
const embedMatch = window.location.pathname.match(/^\/embed\/([^/]+)$/);
function consumeEmbedToken() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const token = params.get("token") ?? "";
  const target = readNotificationTarget(window.location.hash);
  window.history.replaceState(
    window.history.state,
    "",
    window.location.pathname + window.location.search,
  );
  return { token, target, restore: params.has("restore") };
}
const initialEmbedToken = embedMatch
  ? consumeEmbedToken()
  : { token: "", target: undefined, restore: false };
function EmbedPage({ dashboardId }: { dashboardId: string }) {
  const [session, setToken] = useState(initialEmbedToken);
  const notify = useMemo(
    () => createEmbedNotifier(session.target, dashboardId),
    [session, dashboardId],
  );
  const connectViewer = useMemo(
    () => (session.target ? connectParent(session.target) : undefined),
    [session],
  );
  const prepareSelection = useMemo(
    () => (session.restore ? prepareBookmark(session.target) : undefined),
    [session],
  );
  const notifyDates = useMemo(
    () => (values: import("@flash_board/schema").DateFilterValues) => {
      if (!Object.keys(values).length) return;
      notify({
        kind: "calendar",
        dashboardId,
        activeCount: Object.values(values).filter(Boolean).length,
      });
    },
    [notify, dashboardId],
  );
  useEffect(() => {
    const refresh = () => setToken(consumeEmbedToken());
    window.addEventListener("hashchange", refresh);
    return () => window.removeEventListener("hashchange", refresh);
  }, []);
  return (
    <main className="embed-page">
      <EmbeddedDashboard
        dashboardId={dashboardId}
        baseUrl=""
        token={session.token}
        refreshKey={session.target?.channel}
        connectViewer={connectViewer}
        prepareSelection={prepareSelection}
        onStatusChange={notify}
        onQueryStatus={notify}
        onDateFilterChange={notifyDates}
      />
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  embedMatch ? (
    <EmbedPage dashboardId={decodeURIComponent(embedMatch[1])} />
  ) : (
    <Studio />
  ),
);
