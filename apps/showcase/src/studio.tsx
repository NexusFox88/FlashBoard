import React, { useEffect, useMemo, useRef, useState } from "react";
import { ResultChart } from "@flash_board/react/chart";
import { Header, Footer } from "./showcase";
import { Icon } from "./graphics";
import {
  pages,
  samples,
  parseRows,
  analyze,
  defaults,
  filterValues,
  matchesFilter,
  colors,
  maxBytes,
  type Source,
  type Settings,
  type Example,
  type StudioMode,
} from "./studio-data";
import { agentPrompt, component, save, snapshot } from "./studio-export";
import { docs } from "./content";
import { version } from "../package.json";

const types = ["bar", "line", "metric", "table"] as const;
const sums = ["sum", "avg", "min", "max", "count"] as const;
const formats = ["number", "USD", "percent"] as const;
const accents = Object.keys(colors) as Settings["color"][];
const exampleNames = Object.keys(samples) as Example[];

// Only public examples can produce a share link. Indices refer to known sample
// fields and values, never a custom title, pasted data or a dataset ID.
function exampleHash(name: Example, source: Source, s: Settings) {
  return [
    name,
    types.indexOf(s.type),
    source.fields.indexOf(s.dimension),
    source.measures.indexOf(s.measure),
    sums.indexOf(s.op),
    accents.indexOf(s.color),
    formats.indexOf(s.format),
    source.fields.indexOf(s.filter),
    filterValues(source, s.filter).indexOf(s.match),
    s.span,
  ].join(".");
}
function fromHash(hash: string) {
  const [label, ...rest] = hash.slice(1).split(".");
  const example = exampleNames.find((n) => n === label);
  if (!example || rest.length !== 9) return;
  const [type, x, y, op, color, format, field, value, span] = rest.map(Number);
  const source = parseRows(samples[example]);
  const filter = source.fields[field] ?? "";
  const settings: Settings = {
    title: "",
    type: types[type],
    dimension: source.fields[x],
    measure: source.measures[y],
    op: sums[op],
    format: formats[format],
    color: accents[color],
    filter,
    match: filterValues(source, filter)[value] ?? "",
    span: span === 6 ? 6 : 12,
  };
  if (
    settings.type &&
    settings.dimension &&
    settings.measure &&
    settings.op &&
    settings.format &&
    settings.color &&
    exampleHash(example, source, settings) === hash.slice(1)
  )
    return { example, settings };
}

function OnlineSample({ name }: { name: Example }) {
  // Rebuild from a bundled fixture. Nothing in this form depends on the editor.
  const fixture = parseRows(samples[name]);
  const sample = analyze(fixture, defaults(fixture), "");
  return (
    <form
      action="https://stackblitz.com/run"
      method="post"
      target="_blank"
      rel="noopener noreferrer"
      className="wb-sandbox"
    >
      <input type="hidden" name="project[title]" value="FlashBoard chart" />
      <input type="hidden" name="project[template]" value="create-react-app" />
      <input
        type="hidden"
        name="project[files][public/index.html]"
        value={'<div id="root"></div>'}
      />
      <input
        type="hidden"
        name="project[files][src/index.tsx]"
        value={
          'import React from "react"; import {createRoot} from "react-dom/client"; import Report from "./Report"; createRoot(document.getElementById("root")!).render(<Report/>);'
        }
      />
      <input
        type="hidden"
        name="project[files][src/Report.tsx]"
        value={component(sample.props)}
      />
      <input
        type="hidden"
        name="project[dependencies]"
        value={JSON.stringify({
          react: "^19.0.0",
          "react-dom": "^19.0.0",
          "@flash_board/react": version,
          "@types/react": "^19.0.0",
          "@types/react-dom": "^19.0.0",
        })}
      />
      <button type="submit">
        Open original sample in StackBlitz <Icon name="external" size={15} />
      </button>
    </form>
  );
}

function Inspector({
  mode,
  source,
  settings,
}: {
  mode: StudioMode;
  source: Source;
  settings: Settings;
}) {
  if (mode === "ai-usage-dashboard") {
    const rows = source.rows.filter((row) => matchesFilter(row, settings));
    const totals = source.measures.filter((field) =>
      /^(input|output|total)_?tokens$/i.test(field),
    );
    if (!totals.length)
      return <p>Add inputTokens or outputTokens to inspect usage.</p>;
    return (
      <dl className="wb-totals">
        {totals.map((field) => {
          const values = rows.map((r) => r[field]);
          const sum = values.reduce<number>((n, v) => n + Number(v), 0);
          const complete =
            Number.isSafeInteger(sum) &&
            values.every(
              (v) =>
                v !== null && Number.isSafeInteger(Number(v)) && Number(v) >= 0,
            );
          return (
            <div key={field}>
              <dt>{field}</dt>
              <dd>{complete ? sum.toLocaleString("en-US") : "Incomplete"}</dd>
            </div>
          );
        })}
      </dl>
    );
  }
  if (mode === "json-to-chart" || mode === "csv-to-dashboard") {
    return (
      <details className="wb-fields">
        <summary>Inspect {source.fields.length} fields</summary>
        <ul>
          {source.fields.map((field) => {
            const cells = source.rows
              .map((row) => row[field])
              .filter((value) => value != null);
            return (
              <li key={field}>
                <strong>{field}</strong> ·{" "}
                {source.measures.includes(field)
                  ? "numeric"
                  : !cells.length
                    ? "empty"
                    : typeof cells[0]}{" "}
                · {source.rows.length - cells.length} missing
              </li>
            );
          })}
        </ul>
      </details>
    );
  }
  return null;
}

type View = { example?: Example; text: string; settings?: Settings };
function Dataset({ mode }: { mode: StudioMode }) {
  const file = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const sample = pages[mode].sample;
  const [view, setView] = useState<View>({
    example: sample,
    text: samples[sample],
  });
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  function update(next: View) {
    seq.current++;
    setError("");
    setView(next);
    setRevision((i) => i + 1);
  }
  useEffect(() => {
    const opened = fromHash(location.hash);
    if (opened) update({ ...opened, text: samples[opened.example] });
    setReady(true);
  }, []);
  async function read(input: HTMLInputElement) {
    const item = input.files?.[0];
    if (!item) return;
    input.value = "";
    const id = ++seq.current;
    if (item.size > maxBytes) {
      setError("Choose a file up to 1 MiB.");
      return;
    }
    try {
      const text = await item.text();
      if (id === seq.current) update({ text });
    } catch {
      if (id === seq.current)
        setError("Could not read this file. Try pasting the table.");
    }
  }
  const parsed = useMemo(() => {
    try {
      return { data: parseRows(view.text) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [view.text]);
  return (
    <section className="wb-shell" aria-label="Build a chart">
      <div className="wb-input">
        <div className="wb-row">
          <label htmlFor="wb-input">Source data</label>
          <select
            aria-label="Load example"
            value={view.example ?? ""}
            onChange={(e) => {
              const example = e.target.value as Example;
              update({ example, text: samples[example] });
            }}
          >
            <option value="" disabled>
              Custom data
            </option>
            {exampleNames.map((n) => (
              <option key={n} value={n}>
                {n} sample
              </option>
            ))}
          </select>
        </div>
        <textarea
          id="wb-input"
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          placeholder="Paste CSV, JSON or a table…"
          value={view.text}
          onChange={(e) => update({ text: e.target.value })}
        />
        <input
          ref={file}
          hidden
          type="file"
          accept=".csv,.json,.tsv,.txt"
          onChange={(e) => void read(e.target)}
        />
        <div className="wb-row">
          <button className="wb-file" onClick={() => file.current?.click()}>
            <Icon name="download" size={15} />
            Open file
          </button>
          <button
            onClick={() => {
              update({ text: "" });
              document.getElementById("wb-input")?.focus();
            }}
          >
            Clear
          </button>
        </div>
        {error && <p role="alert">{error} Previous input kept.</p>}
      </div>
      {parsed.data ? (
        <Workspace
          key={revision}
          source={parsed.data}
          ready={ready}
          mode={mode}
          view={view}
        />
      ) : (
        <div className="wb-empty">
          <h2>
            {view.text.trim() ? "Check your input" : "Start with a table"}
          </h2>
          <p role="status">{parsed.error}</p>
          <button
            className="wb-button"
            onClick={() => update({ example: sample, text: samples[sample] })}
          >
            Restore sample
          </button>
        </div>
      )}
    </section>
  );
}

function Workspace({
  source,
  view,
  mode,
  ready,
}: {
  source: Source;
  view: View;
  mode: StudioMode;
  ready: boolean;
}) {
  const [s, set] = useState(view.settings ?? defaults(source));
  function change(patch: Partial<Settings>) {
    set({ ...s, ...patch });
    setStatus("");
  }
  const [id, setId] = useState("");
  const [badge, setBadge] = useState(false);
  const [tab, setTab] = useState(
    mode === "csv-to-dashboard" ? "Dashboard JSON" : "React",
  );
  const [status, setStatus] = useState("");
  const preview = useRef<HTMLDivElement>(null);
  const model = useMemo(() => {
    try {
      return { ok: analyze(source, s, id) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [source, s, id]);
  const output = model.ok;
  const code = output
    ? tab === "React"
      ? component(output.props)
      : tab === "Dashboard JSON"
        ? JSON.stringify(output.dashboard, null, 2)
        : agentPrompt
    : "";
  async function copy(value: string, message: string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(message);
    } catch {
      setStatus(
        "Clipboard unavailable. Select the text below or download a copy.",
      );
    }
  }
  const graph = s.type === "bar" || s.type === "line";
  const values = filterValues(source, s.filter);
  const countOnly = !source.measures.length;
  const [fileType, setFileType] = useState<"SVG" | "PNG" | "HTML">("HTML");
  return (
    <>
      <div className="wb-config">
        <div className="wb-pair">
          <label>
            Group by
            <select
              disabled={s.type === "metric"}
              value={s.dimension}
              onChange={(e) => change({ dimension: e.target.value })}
            >
              {source.fields.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label>
            Calculate
            <select
              value={s.op}
              onChange={(e) => change({ op: e.target.value as Settings["op"] })}
            >
              {!countOnly && (
                <>
                  <option value="sum">Sum</option>
                  <option value="avg">Average</option>
                  <option value="min">Minimum</option>
                  <option value="max">Maximum</option>
                </>
              )}
              <option value="count">Count rows</option>
            </select>
          </label>
        </div>
        <div className="wb-pair">
          <label>
            Measure
            <select
              disabled={s.op === "count"}
              value={s.measure}
              onChange={(e) => change({ measure: e.target.value })}
            >
              {countOnly ? (
                <option value="">All rows</option>
              ) : (
                source.measures.map((f) => <option key={f}>{f}</option>)
              )}
            </select>
          </label>
          <label>
            Display
            <select
              value={s.format}
              onChange={(e) =>
                change({ format: e.target.value as Settings["format"] })
              }
            >
              <option value="number">Number</option>
              <option value="USD">USD</option>
              <option value="percent">Percent (0–1)</option>
            </select>
          </label>
        </div>
        <div className="wb-pair">
          <label>
            Filter by
            <select
              value={s.filter}
              onChange={(e) => change({ filter: e.target.value, match: "" })}
            >
              <option value="">No filter</option>
              {source.fields.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label>
            Value
            <select
              disabled={!s.filter}
              value={s.match}
              onChange={(e) => change({ match: e.target.value })}
            >
              <option value="">All</option>
              {values.map((v) => (
                <option key={v} value={v}>
                  {String(JSON.parse(v))}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Chart title
          <input
            placeholder="Automatic"
            maxLength={200}
            value={s.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        <div className="wb-row">
          <div className="wb-colors" role="group" aria-label="Series color">
            {accents.map((color) => (
              <button
                key={color}
                style={{ background: colors[color] }}
                disabled={!graph}
                aria-label={color}
                aria-pressed={s.color === color}
                onClick={() => change({ color })}
              />
            ))}
          </div>
          <select
            aria-label="Dashboard width"
            value={s.span}
            onChange={(e) => change({ span: e.target.value === "6" ? 6 : 12 })}
          >
            <option value="12">Full width</option>
            <option value="6">Half width</option>
          </select>
        </div>
      </div>
      <div className="wb-result">
        <div className="wb-row">
          <div className="wb-tabs" role="group" aria-label="Chart type">
            {types.map((type) => (
              <button
                key={type}
                aria-pressed={s.type === type}
                onClick={() => change({ type })}
              >
                {type}
              </button>
            ))}
          </div>
          {view.example ? (
            <button
              className="wb-share"
              onClick={() => {
                const url =
                  location.origin +
                  location.pathname +
                  "#" +
                  exampleHash(view.example!, source, s);
                void copy(
                  url,
                  "Sample link copied. Custom title and dataset ID omitted.",
                );
              }}
            >
              Copy sample link <Icon name="copy" size={14} />
            </button>
          ) : (
            <span>Local data · sharing off</span>
          )}
        </div>
        {output ? (
          <>
            <Inspector mode={mode} source={source} settings={s} />
            <div className="wb-preview" ref={preview} data-width={s.span}>
              {ready && (
                <ResultChart
                  key={[s.type, s.dimension, s.measure, s.op, s.match].join(
                    " ",
                  )}
                  {...output.props}
                />
              )}
            </div>
            <div className="wb-row wb-summary">
              <span role="status">
                {source.format} · {output.matches} of {source.rows.length} rows
                · {source.fields.length} fields
              </span>
              <div>
                <select
                  aria-label="Snapshot format"
                  value={graph ? fileType : "HTML"}
                  onChange={(e) =>
                    setFileType(e.target.value as typeof fileType)
                  }
                >
                  <option>HTML</option>
                  {graph && (
                    <>
                      <option>SVG</option>
                      <option>PNG</option>
                    </>
                  )}
                </select>
                <button
                  className="wb-button"
                  onClick={() => {
                    void snapshot(
                      graph ? fileType : "HTML",
                      preview.current!,
                      output.props,
                      badge,
                    ).then(
                      () =>
                        setStatus(
                          "Saved a local snapshot with the displayed results.",
                        ),
                      (e) => setStatus(e.message),
                    );
                  }}
                >
                  <Icon name="download" size={15} />
                  Save
                </button>
              </div>
            </div>
            {(!graph || fileType === "HTML") && (
              <label className="wb-badge">
                <input
                  type="checkbox"
                  checked={badge}
                  onChange={(e) => setBadge(e.target.checked)}
                />
                Add “Built with FlashBoard” to HTML
              </label>
            )}
          </>
        ) : (
          <div role="alert">{model.error}</div>
        )}
        <p className="wb-status" role="status">
          {status}
        </p>
      </div>
      {output && (
        <div className="wb-code">
          <div className="wb-row">
            <div className="wb-tabs" role="group" aria-label="Export type">
              {["React", "Dashboard JSON", "Agent"].map((t) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => {
                    setTab(t);
                    setStatus("");
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            <div>
              <button
                onClick={() =>
                  save(
                    new Blob([code], {
                      type:
                        tab === "Dashboard JSON"
                          ? "application/json"
                          : "text/plain",
                    }),
                    tab === "React"
                      ? "Report.tsx"
                      : tab === "Agent"
                        ? "prompt.txt"
                        : "dashboard.json",
                  )
                }
              >
                <Icon name="download" />
                Download
              </button>
              <button
                className="wb-button"
                onClick={() => void copy(code, "Copied " + tab + ".")}
              >
                <Icon name="copy" />
                Copy{" "}
                {tab === "React"
                  ? "React"
                  : tab === "Agent"
                    ? "prompt"
                    : "JSON"}
              </button>
            </div>
          </div>
          {tab === "Dashboard JSON" ? (
            <>
              <label>
                Registered dataset ID
                <input
                  maxLength={128}
                  placeholder="Replace the placeholder before publishing"
                  value={id}
                  onChange={(e) => {
                    setId(e.target.value.replace(/[\x00-\x1f]/g, ""));
                    setStatus("");
                  }}
                />
              </label>
              <p>
                Use the same column names and types. Includes filter values and
                layout, omits source rows. Display formats come from your live
                dataset.
              </p>
            </>
          ) : tab === "React" ? (
            <p>
              Includes the displayed result rows. Review them before committing
              this React 19 component.
            </p>
          ) : (
            <p>
              Download the dashboard JSON first. Review its filters and keep it
              in your local project.
            </p>
          )}
          {tab === "React" && view.example && (
            <OnlineSample name={view.example} />
          )}
          <pre tabIndex={0}>
            <code>{code}</code>
          </pre>
        </div>
      )}
    </>
  );
}

export function Studio({ mode }: { mode: StudioMode }) {
  const base = mode === "playground" ? "../" : "../../";
  const entry = pages[mode];
  return (
    <>
      <Header base={base} />
      <main data-workbench={mode} className="wb">
        <header>
          <h1>{entry.title}</h1>
          <p>{entry.intro}</p>
        </header>
        <Dataset mode={mode} />
        <section className="wb-notes">
          <div>
            <h2>Working with your data</h2>
            <p>{entry.tip}</p>
            <p>
              Up to 1 MiB, 1,000 rows and 30 fields. Rows stay in this browser
              tab. Closing it clears your work. Only use data you can safely
              view and export.
            </p>
            <a href={docs + "react-embedding"}>
              Embed in React <Icon name="arrow" />
            </a>
          </div>
          <div>
            <h2>Other tools</h2>
            {(Object.keys(pages) as StudioMode[])
              .filter((key) => key !== mode)
              .map((key) => (
                <a
                  key={key}
                  href={
                    base +
                    (key === "playground"
                      ? "playground/"
                      : "tools/" + key + "/")
                  }
                >
                  {pages[key].title}
                  <Icon name="arrow" />
                </a>
              ))}
          </div>
        </section>
      </main>
      <Footer base={base} />
    </>
  );
}
