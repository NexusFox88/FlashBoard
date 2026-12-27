import React, { lazy, Suspense, useEffect, useState } from "react";
import { templates, recipes } from "./recipes";
import { Header, Footer } from "./showcase";
import {
  catalog,
  dependencies,
  install,
  usage,
  type Entry,
  type Id,
} from "./registry";
import { docs } from "./content";
import { version } from "../package.json";
const Preview = lazy(() => import("./registry-preview"));
function Sketch({ id }: { id: Id }) {
  const nums = {
    "revenue-card": "$28,460",
    "comparison-card": "+18.58%",
    "saas-overview": "$40",
    "sales-analytics": "$4,000",
    "usage-analytics": "15 units",
  };
  const controls = {
    "comparison-picker": "Previous period",
    "date-range": "Jan 1 – Jan 31",
    "dimension-filter": "United States",
    "csv-export": "Download CSV",
    "metric-explanation": "How is this calculated?",
    "drilldown-drawer": "View details",
  };
  const number = nums[id as keyof typeof nums],
    control = controls[id as keyof typeof controls];
  const line = id === "time-series" || number;
  const bars =
    id === "task-analytics" ||
    id === "breakdown" ||
    id === "customer-activity" ||
    id === "funnel";
  return (
    <div className="lib-sketch" aria-hidden="true">
      <div>
        {number && <b>{number}</b>}
        {control ? (
          <span>
            {control} &nbsp;{" "}
            {id === "drilldown-drawer" ? "→" : id === "csv-export" ? "↓" : "⌄"}
          </span>
        ) : id === "kpi-grid" ? (
          <strong>$28k &nbsp; 320 &nbsp; 4.2%</strong>
        ) : (
          <svg viewBox="0 0 156 60" width={number ? 80 : 162} height="62">
            {line ? (
              <>
                <path
                  d="M1 51L15 39L26 42L45 21L55 31L69 25L79 34L95 14L111 21L128 7L143 16L155 4V59H1Z"
                  fill="currentColor"
                  opacity=".08"
                />
                <path
                  d="M1 51L15 39L26 42L45 21L55 31L69 25L79 34L95 14L111 21L128 7L143 16L155 4"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  fill="none"
                />
              </>
            ) : bars ? (
              [144, 103, 77, 52].map((w, i) => (
                <rect
                  key={i}
                  x={id === "funnel" ? (156 - w) / 2 : 5}
                  y={2 + i * 15}
                  width={id === "task-analytics" ? [72, 141, 52, 111][i] : w}
                  height="10"
                  rx={3}
                  fill="currentColor"
                  opacity={1 - i * 0.18}
                />
              ))
            ) : id === "cohort" ? (
              Array.from({ length: 20 }, (_, i) => (
                <rect
                  key={i}
                  x={(i % 5) * 31}
                  y={Math.floor(i / 5) * 15}
                  width={28}
                  height={12}
                  rx={2}
                  fill="currentColor"
                  opacity={1 - (i % 5) * 0.18 - Math.floor(i / 5) * 0.06}
                />
              ))
            ) : (
              [17, 28, 22, 31, 42, 35, 28, 45, 53, 36, 46, 58].map((h, i) => (
                <rect
                  key={i}
                  x={i * 13}
                  y={60 - h}
                  width={10}
                  height={h}
                  rx={2}
                  fill="currentColor"
                  opacity={0.46 + i * 0.045}
                />
              ))
            )}
          </svg>
        )}
      </div>
    </div>
  );
}
// The static catalog is usable before its asynchronous client bundle arrives.
// Only enable actions once React can handle the user's first interaction.
function useReady() {
  const [ready, mount] = useState(false);
  useEffect(() => mount(true), []);
  return ready;
}
function Index() {
  const ready = useReady();
  const [term, search] = useState(""),
    [group, filter] = useState("All");
  const entries = catalog.filter(
    ([id, title, g, desc]) =>
      (group === "All" || group === g) &&
      [id, title, desc]
        .join(" ")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  return (
    <>
      <h1>Analytics components</h1>
      <p className="lib-intro">
        Bring your own data. Copy the React source or install with shadcn.
        <br />
        Add FlashBoard queries when you need server-side access control.{" "}
        <a className="studio-anchor" href="#templates">
          Try four dashboards ↓
        </a>
      </p>
      <div className="lib-tools" id="catalog">
        <div role="group" aria-label="Category">
          {["All", "Metrics", "Charts", "Controls", "Reports"].map((g) => (
            <button
              key={g}
              disabled={!ready}
              aria-pressed={group === g}
              onClick={() => filter(g)}
            >
              {g}
            </button>
          ))}
        </div>
        <input
          disabled={!ready}
          placeholder="Search components"
          aria-label="Search components"
          type="search"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div role="status" className="lib-count">
        {entries.length} components
      </div>
      <div className="lib-list">
        {entries.map(([id, title, g, desc]) => (
          <a key={id} href={id + "/"}>
            <Sketch id={id} />
            <h2>
              {title} <span aria-hidden>↗</span>
            </h2>
            <p>{desc}</p>
          </a>
        ))}
      </div>
      {!entries.length && (
        <button
          onClick={() => {
            filter("All");
            search("");
          }}
        >
          Clear search and filters
        </button>
      )}
      <p className="lib-meta">
        React 19 · TypeScript · <a href="../r/LICENSE">MIT</a> ·{" "}
        <a href="../r/registry.json">Registry JSON</a> ·{" "}
        <a href="../r/checksums.json">SHA-256</a>
      </p>
    </>
  );
}
function signal(id: Id, action: string) {
  window.dispatchEvent(
    new CustomEvent("flashboard:catalog", { detail: { id, action } }),
  );
}
function Copy({
  ready,
  value,
  id,
  action,
}: {
  ready: boolean;
  value: string;
  id: Id;
  action: string;
}) {
  const [status, set] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => set(""), 2400);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <button
      className="lib-copy"
      disabled={!ready}
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
          signal(id, action);
        } catch {
          set("Select text to copy");
        }
      }}
    >
      {status || "Copy"}
    </button>
  );
}
type Source = { path: string; content: string };
function Detail({ entry, files }: { entry: Entry; files: Source[] }) {
  const [id, title, group, summary, props] = entry;
  const [state, select] = useState("Sample");
  const [dark, theme] = useState(false);
  const ready = useReady();
  const deps = dependencies(id);
  const cmd = install(id);
  const base = "../../r/" + id + "/";
  const [tab, choose] = useState(0);
  const sources = [{ path: "example.tsx", content: usage(entry) }, ...files];
  return (
    <>
      <a className="lib-link" href="../">
        ← Components
      </a>
      <h1>{title}</h1>
      <p className="lib-intro">{summary}</p>
      <div className="lib-frame">
        <div className="lib-head">
          <strong>Preview</strong>
          <select
            disabled={!ready}
            aria-label="Example state"
            value={state}
            onChange={(e) => select(e.target.value)}
          >
            {["Sample", "Zero", "Null", "Empty", "Loading", "Error"].map(
              (s) => (
                <option key={s}>{s}</option>
              ),
            )}
          </select>
          <button
            disabled={!ready}
            onClick={() => theme(!dark)}
            aria-pressed={dark}
          >
            Dark mode
          </button>
        </div>
        <div className="lib-canvas" data-dark={dark}>
          <div className="lib-demo" data-id={id}>
            {ready ? (
              <Suspense fallback={<p role="status">Loading…</p>}>
                <Preview
                  entry={entry}
                  state={state}
                  key={state}
                  dark={dark}
                  retry={() => select("Sample")}
                />
              </Suspense>
            ) : (
              <p role="status">Loading preview…</p>
            )}
          </div>
        </div>
      </div>
      {id === "csv-export" && (
        <p>
          Try a denied export. The example starts disabled until you supply a
          grant and a server callback.
        </p>
      )}
      {[
        "saas-overview",
        "cohort",
        "usage-analytics",
        "sales-analytics",
        "result-switch",
        "metric-explanation",
      ].includes(id) && (
        <p>
          <a className="studio-anchor" href={"../../studio/" + id + ".mp4"}>
            Watch the 7-second example →
          </a>
        </p>
      )}
      <h2>Install</h2>
      <div className="lib-command">
        <code>{cmd}</code>
        <Copy ready={ready} id={id} action="install-command" value={cmd} />
      </div>
      <p>
        In a configured shadcn project, run the command above. Or copy{" "}
        {files.length} source files into <code>src/components</code> and adjust
        the alias in the example. Keep the{" "}
        <a href="../../r/LICENSE">MIT notice</a>.{" "}
        {deps.length
          ? "Install " + deps.join(" and ") + " if copying manually."
          : "Only React is required."}
      </p>
      <h2>Use your data</h2>
      <p>{props}</p>
      <div className="lib-frame">
        <div className="lib-head lib-tabs">
          {sources.map(({ path }, i) => (
            <button
              key={path}
              disabled={!ready}
              aria-pressed={tab === i}
              onClick={() => choose(i)}
            >
              {i ? path.split("/").pop() : "Example"}
            </button>
          ))}
          <Copy
            ready={ready}
            key={tab}
            value={sources[tab].content}
            id={id}
            action={tab ? "source" : "example"}
          />
        </div>
        {sources.map(({ path, content }, i) => (
          <div key={path} hidden={tab !== i}>
            <pre tabIndex={0} aria-label={path}>
              <code data-source={i ? path : undefined}>{content}</code>
            </pre>
            <a download href={base + path.split("/").pop()}>
              Download {path.split("/").pop()} ↓
            </a>
          </div>
        ))}
      </div>
      <h2>Handle missing data</h2>
      <p>
        Show a loading message while fetching, an empty state for no records and
        a retry button on failure.{" "}
        {id === "task-analytics" || id === "result-switch"
          ? "Keep these states in your parent component."
          : "You can pass loading, error and onRetry."}{" "}
        {id === "task-analytics" || id === "customer-activity"
          ? "The zero example has no tasks. A missing owner appears as Unassigned."
          : group === "Controls"
            ? "Zero and Null illustrate a cleared, unavailable or minimal selection."
            : "Zero is a measured value. Missing amounts and undefined rates appear as a dash."}
      </p>
      <h2>Connect a query service</h2>
      <p>
        Already have authorized data? Keep using it. For tenant-scoped queries,{" "}
        <a
          onClick={() => signal(id, "viewer-guide")}
          href={docs + "components#connect-a-viewer"}
        >
          connect the Viewer SDK
        </a>{" "}
        in the parent.
      </p>
      <details>
        <summary>Files, license and removal</summary>
        <p>
          FlashBoard {version} · React 19 ·{" "}
          <a href="../../r/LICENSE">MIT license</a> ·{" "}
          <a href={"../../r/" + id + ".json"}>Registry item</a> ·{" "}
          <a href="../../r/checksums.json">SHA-256</a>
        </p>
        <p>
          Remove the import and unused files (
          {files.map((f) => f.path).join(", ")}). Keep shared files and
          dependencies referenced elsewhere. Retain the license when
          redistributing source.
        </p>
      </details>
    </>
  );
}
export function Library({ id, files = [] }: { id?: string; files?: Source[] }) {
  const base = id ? "../../" : "../";
  return (
    <div data-library={id || "all"}>
      <Header base={base} />
      <main className={"library" + (id ? " lib-detail" : "")}>
        {id ? (
          <Detail entry={catalog.find((e) => e[0] === id)!} files={files} />
        ) : (
          <>
            <Index />
            <section className="studio-links" id="templates">
              <h2>Dashboard templates</h2>
              <p>
                Try the filters, check the numbers and take the React source.
                Each project runs with local data.
              </p>
              <div>
                {Object.entries(templates).map(([id, [title]]) => (
                  <a key={id} href={"../templates/" + id + "/"}>
                    {title} →
                  </a>
                ))}
              </div>
              <video
                controls
                playsInline
                preload="none"
                width="1600"
                height="900"
                style={{ height: "auto" }}
                aria-label="Four dashboards in 28 seconds"
                poster="../studio/templates.jpg"
                src="../studio/templates.mp4"
              >
                <track
                  kind="captions"
                  srcLang="en"
                  label="English"
                  src="../studio/templates.vtt"
                />
              </video>
              <p>
                <a href="../studio/short.mp4">15-second version</a> ·{" "}
                <a href="../dashboard-media.tar.gz" download>
                  Download videos and images
                </a>{" "}
                · <a href="../studio/architecture.svg">Data flow</a>
              </p>
              <h2>
                <a href="../blog/">Engineering blog →</a>
              </h2>
              {recipes.map((r) => (
                <a key={r.slug} href={"../learn/" + r.slug + "/"}>
                  {r.title} →
                </a>
              ))}
              <a href="../guides.atom">Subscribe via Atom</a>
            </section>
          </>
        )}
      </main>
      <Footer base={base} />
    </div>
  );
}
