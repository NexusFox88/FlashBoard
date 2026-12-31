import { RevenueStory } from "./revenue";
import { ReviewStory } from "./metric-review";
import React, { useState, useRef, useEffect } from "react";
import { repo, docs, pages } from "./content";
import { Walkthrough } from "./walkthrough";
import { Connections } from "./connections";
import { Market } from "./market";
import { identifiers } from "./sample";
import { Figure } from "./figures";
import { Github, Icon } from "./graphics";
import { version } from "../package.json";
import { registryVersion as cliVersion } from "../../../packages/cli/package.json";

const install = "npx skills add NexusFox88/FlashBoard --skill flashboard";
const prompt =
  "Use the FlashBoard skill. Inspect the schema of my configured read-only orders source. Embed monthly revenue in this app with a country filter and CSV export. Use the tenant from our backend session. Check one month against the orders before showing the diff. Keep credentials on the server.";
const cliPrompt =
  "Use the installed FlashBoard CLI without a Skill. Check the service with doctor. Inspect the read-only orders source, validate the query and reconcile one month of revenue. Embed the dashboard with a country filter and CSV export. Derive tenant access from our backend session. Keep credentials on the server.";
const sampleCommand = `npx --yes @flash_board/cli@${cliVersion} demo analytics-demo
cd analytics-demo/host
npm start`;
const sources = [
  ["postgresql", "PostgreSQL"],
  ["mysql", "MySQL"],
  ["clickhouse", "ClickHouse"],
  ["duckdb", "DuckDB"],
  ["trino", "Trino"],
  ["sqlite", "SQLite"],
];
export function Header({ base = "./" }: { base?: string }) {
  return (
    <nav className="site-nav" aria-label="Main navigation">
      <a className="logo" href={base} aria-label="FlashBoard home">
        <img src={base + "logo.svg"} width="134" height="22" alt="FlashBoard" />
      </a>
      <div className="nav-center">
        <a href={base + "playground/"}>Playground</a>
        <a href={base + "#codex"}>
          <Icon name="play" size={16} /> Watch Codex
        </a>
        <a href={base + "components/"}>Components</a>
        <a href={base + "#guides"}>Guides</a>
        <a href={base + "blog/"}>Blog</a>
        <a href={base + "integrations/"}>Integrations</a>
        <a href={docs}>
          Docs <Icon name="external" size={13} />
        </a>
      </div>
      <div className="nav-right">
        <a className="github" href={repo}>
          <Github /> GitHub
        </a>
        <details
          className="menu"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }
          }}
        >
          <summary aria-label="Menu">
            <Icon name="menu" size={23} />
            <Icon name="close" size={23} />
          </summary>
          <div
            onClick={(e) => {
              if (e.target instanceof HTMLAnchorElement)
                e.currentTarget.closest("details")!.open = false;
            }}
          >
            <a href={base + "#try"}>Live demo</a>
            <a href={base + "playground/"}>Playground</a>
            <a href={base + "integrations/"}>Integrations</a>
            <a href={base + "built-with-flashboard/"}>Built with FlashBoard</a>
            <a href={base + "compare/"}>Compare</a>
            <a href={base + "#codex"}>
              <Icon name="play" size={16} /> Watch Codex
            </a>
            <a href={base + "#start"}>Get started</a>
            <a href={base + "components/"}>Components</a>
            <a href={base + "#guides"}>Guides</a>
            <a href={base + "blog/"}>Blog</a>
            <a href={docs + "data-sources"}>Connectors</a>
            <a href={docs}>
              Docs <Icon name="external" size={13} />
            </a>
            <a href={repo}>
              GitHub <Github />
            </a>
          </div>
        </details>
      </div>
    </nav>
  );
}
export function Footer({ base = "./" }: { base?: string }) {
  return (
    <footer className="site-footer">
      <a href={base}>
        <img width="120" height="20" alt="FlashBoard" src={base + "logo.svg"} />
      </a>
      <span>
        <a href={repo + "/releases/tag/v" + version}>v{version}</a> ·{" "}
        <a href={repo + "/blob/main/LICENSE"}>MIT</a>
      </span>
      <a href={base + "blog/"}>Blog</a>
      <a href={base + "built-with-flashboard/"}>Built with FlashBoard</a>
      <a href={base + "open-metrics/"}>Open metrics</a>
      <a href={docs + "readiness"}>Deployment</a>
      <a href={base + "embedded-analytics-mcp/"}>MCP</a>
      <a href={docs + "downloads"}>Downloads</a>
      <a href={repo}>
        GitHub <Icon name="external" size={13} />
      </a>
    </footer>
  );
}
// The prerendered page can appear before its lazy module attaches handlers.
export function useHydrated() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready;
}

export function Copy({ value, label }: { value: string; label: string }) {
  const ready = useHydrated();
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!status) return;
    const id = setTimeout(() => setStatus(""), 2800);
    return () => clearTimeout(id);
  }, [status]);
  return (
    <button
      className="copy"
      disabled={!ready}
      aria-label={label}
      title={label}
      onClick={async (event) => {
        const container =
          event.currentTarget.closest(".note-code") ??
          event.currentTarget.parentElement?.closest("div");
        try {
          await navigator.clipboard.writeText(value);
          setStatus("Copied");
        } catch {
          const target = Array.from(
            container?.querySelectorAll("code, p, pre") ?? [],
          ).find((item) => item.textContent === value);
          const selection = window.getSelection();
          if (target && selection) {
            const range = document.createRange();
            range.selectNodeContents(target);
            selection.removeAllRanges();
            selection.addRange(range);
            setStatus("Selected · copy manually");
          } else {
            setStatus("Select and copy manually");
          }
        }
      }}
    >
      <span role="status">{status}</span>
      <Icon name={status === "Copied" ? "check" : "copy"} />
    </button>
  );
}
function Interactive({
  close,
  source,
}: {
  close: (country?: string) => void;
  source: string;
}) {
  const [compact, toggle] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const [link, setLink] = useState(source);
  useEffect(() => {
    const el = frame.current!;
    function receive(event: MessageEvent) {
      if (
        event.origin !== location.origin ||
        event.source !== el.contentWindow ||
        event.data?.type !== "sample-market"
      )
        return;
      const country = event.data.country;
      if (country !== "" && !identifiers.includes(country)) return;
      const url = new URL(source, location.href);
      if (country) url.searchParams.set("country", country);
      else url.searchParams.delete("country");
      setLink(url.href);
    }
    window.addEventListener("message", receive);
    let observer: ResizeObserver | undefined;
    function measure() {
      const sample = el.contentDocument?.body;
      if (!sample) return;
      observer?.disconnect();
      observer = new ResizeObserver(() => {
        el.style.height = sample.offsetHeight + "px";
      });
      observer.observe(sample);
    }
    el.addEventListener("load", measure);
    measure();
    return () => {
      el.removeEventListener("load", measure);
      observer?.disconnect();
      window.removeEventListener("message", receive);
    };
  }, []);
  return (
    <div className="interactive">
      <div className="board-bar">
        <button
          className="back"
          onClick={() =>
            close(
              new URL(link, location.href).searchParams.get("country") ?? "",
            )
          }
        >
          <Icon name="back" /> Overview
        </button>
        <div className="width-controls">
          <button
            aria-label="Desktop"
            title="Desktop"
            aria-pressed={!compact}
            onClick={() => toggle(false)}
          >
            <Icon name="desktop" />
          </button>
          <button
            aria-label="Compact"
            title="Compact"
            aria-pressed={compact}
            onClick={() => toggle(true)}
          >
            <Icon name="phone" />
          </button>
        </div>
        <a className="fullscreen" href={link} target="_blank" rel="noreferrer">
          Full screen <Icon name="external" size={14} />
        </a>
      </div>
      <iframe
        ref={frame}
        title="Interactive FlashBoard sample dashboard"
        className={compact ? "compact" : ""}
        src={source}
      />
    </div>
  );
}
function SetupSteps({ cli = false }: { cli?: boolean }) {
  const command = cli ? `npm install @flash_board/cli@${cliVersion}` : install;
  const task = cli ? cliPrompt : prompt;
  return (
    <div className="instructions" data-method={cli ? "cli" : "skill"}>
      <div>
        <header>
          <span>01</span> {cli ? "Install the CLI" : "Install the Skill"}
          <Copy label="Copy command" value={command} />
        </header>
        <code>{command}</code>
        <small>
          {cli ? (
            <>
              Check the version with{" "}
              <samp>npx --no-install flashboard version</samp>.{" "}
              <a href="https://flashboard.mintlify.app/cli#optional-usage-reporting">
                Usage reporting controls
              </a>
            </>
          ) : (
            <>
              Choose Project. Review the{" "}
              <a href="https://www.skills.sh/nexusfox88/flashboard/flashboard/security/snyk">
                security report
              </a>{" "}
              before installing. Check for flashboard in{" "}
              <samp>npx skills list</samp> before starting a new session.
            </>
          )}
        </small>
      </div>
      <div>
        <header>
          <span>02</span> Connect your data
        </header>
        <small>
          <a href={docs + "installation"}>Set up FlashBoard</a> and{" "}
          <a href={docs + "data-sources"}>configure a read-only connection</a>{" "}
          {cli ? (
            <>
              in the <a href={docs + "cli-workflow"}>CLI environment</a>. Run
              <samp>npx --no-install flashboard doctor</samp>.
            </>
          ) : (
            "in a private .flashboard.env file."
          )}{" "}
          Keep credentials out of chat and Git.
        </small>
      </div>
      <div>
        <header>
          <span>03</span> Ask your agent
          <Copy label="Copy prompt" value={task} />
        </header>
        <p>{task}</p>
      </div>
    </div>
  );
}

export function Showcase() {
  const [full, setFull] = useState(false);
  const [selected, select] = useState(-1);
  const [range, change] = useState(0);
  const query = new URLSearchParams();
  if (range) query.set("range", String(range));
  if (selected >= 0) query.set("country", identifiers[selected]);
  const source = "./sample.html" + (query.size ? "?" + query : "");
  const panel = useRef<HTMLDivElement>(null);
  const skillOption = useRef<HTMLInputElement>(null);
  function switchMode(next: boolean) {
    setFull(next);
    requestAnimationFrame(() => {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "start" });
    });
  }
  return (
    <>
      <div className="masthead">
        <Header />
        <main>
          <section className="hero">
            <Connections />
            <h1>
              Embedded BI. <br />
              No extra server.
            </h1>
            <div>
              <p>
                Turn existing queries into dashboards with{" "}
                <a href="#agent">Codex or Claude Code</a>. <br />
                Keep your login and permissions. Open source.
              </p>
              <div className="sdk-try">
                <a href="./nextjs-embedded-analytics/">Next.js SDK ↗</a>
                <code>npx --yes @flash_board/sdk@0.7.0 add</code>
                <Copy
                  label="Copy SDK install command"
                  value="npx --yes @flash_board/sdk@0.7.0 add"
                />
              </div>
              <div className="actions">
                <a href="./playground/" className="button primary">
                  Try playground <Icon name="arrow" size={17} />
                </a>
                <a
                  className="button secondary"
                  href="#agent"
                  onClick={() => skillOption.current?.click()}
                >
                  Build with your agent <Icon name="down" size={17} />
                </a>
              </div>
            </div>
            <a className="guard-link" href="#refunds">
              <Icon name="play" size={16} />
              See Codex fix a revenue error · 60s
            </a>
          </section>
          <section id="try" className="try" aria-label="Interactive sample">
            <div
              className="frame"
              aria-label="Northwind sample"
              role="group"
              ref={panel}
              tabIndex={-1}
            >
              {full ? (
                <Interactive
                  source={source}
                  close={(country) => {
                    if (country !== undefined)
                      select(identifiers.indexOf(country));
                    switchMode(false);
                  }}
                />
              ) : (
                <Market
                  selected={selected}
                  select={select}
                  range={range}
                  change={change}
                  open={() => switchMode(true)}
                />
              )}
            </div>
            <div className="caption">
              <span>
                Browser sample
                {!range &&
                  !full &&
                  selected === -1 &&
                  " · Select United States to see $105,900 of $280,200"}
                {!range &&
                  !full &&
                  selected === 0 &&
                  " · Export the US rows to check $105,900"}
                {!range && full && " · Enter US in Country to filter revenue"}
              </span>
              {!full && (
                <button onClick={() => switchMode(true)}>
                  Open full dashboard <Icon name="arrow" />
                </button>
              )}
            </div>
          </section>
          <section className="sources" aria-label="Data sources">
            <div>
              {sources.map(([id, name]) => (
                <span key={id}>
                  <img loading="lazy" src={"./" + id + ".svg"} alt="" />
                  {name}
                </span>
              ))}
            </div>
            <a href={docs + "data-sources"}>
              Browse all connectors <Icon name="arrow" />
            </a>
          </section>
          <div className="home-resources">
            <a href="#start">Start building</a>
            <a href="./tools/">Free tools</a>
            <a href="./solutions/">Examples</a>
            <a href="./integrations/">Integrations</a>
            <a href="./compare/">Compare</a>
            <a href="./media/">Product films</a>
            <a href="#try" onClick={() => switchMode(true)}>
              Live demo
            </a>
          </div>
          <div id="start">
            <section
              className="split start routes"
              aria-labelledby="route-title"
            >
              <div>
                <span className="eyebrow">Start building</span>
                <h2 id="route-title">Where are you starting?</h2>
                <p>
                  Your backend decides which rows each customer sees. Pick the
                  smallest piece you need.
                </p>
                <details className="local-example">
                  <summary>Try sample orders locally</summary>
                  <p>
                    Use Node.js 22.20+ and Docker Compose in a fresh directory.
                    No account, agent or model key required.
                  </p>
                  <div>
                    <code>{sampleCommand}</code>
                    <Copy label="Copy sample commands" value={sampleCommand} />
                  </div>
                  <p>
                    Open the printed URL. The iframe shows Acme’s $4,000. Enter
                    US in Country for $2,600. If the service fails to start,
                    check that Docker is running.
                  </p>
                  <p>
                    Press Ctrl+C, then run <samp>cd ../service</samp> and{" "}
                    <samp>docker compose down</samp>.{" "}
                    <a href={docs + "first-dashboard"}>
                      Follow the SQLite tutorial
                    </a>
                    .
                  </p>
                </details>
              </div>
              <div className="route-list">
                <div>
                  <h3>I have an app</h3>
                  <p>
                    Keep your login and database. Run reports in your app or
                    embed a saved dashboard.
                  </p>
                  <a href="./sdk-sandbox/#query">SDK sandbox · inspect SQL</a>
                  <a href="./built-with-flashboard/#node-sdk">
                    Node.js SDK · no BI server
                  </a>
                  <a href="./nextjs-postgres-embedded-analytics/#existing-app">
                    Add to Next.js or Vite
                  </a>
                  <a href="./react-embedded-analytics/#example">React chart</a>
                  <a href="./multi-tenant-analytics/#run">iframe</a>
                  <a href="./templates/customer-portal/#postgres">
                    SaaS starter
                  </a>
                  <a href="./nextjs-postgres-embedded-analytics/#run">
                    Next.js template
                  </a>
                </div>
                <div>
                  <h3>I have data</h3>
                  <p>Turn CSV, JSON or an API response into a React chart.</p>
                  <a href="./playground/#workbench">Use my data</a>
                  <a href="./templates/ai-usage/#workshop">
                    AI usage dashboard
                  </a>
                  <a href="./components/#catalog">19 React components</a>
                  <a href="./recharts-embedded-dashboard/#run">
                    Recharts template
                  </a>
                  <a href="./headless-embedded-analytics/#query">
                    Headless API
                  </a>
                </div>
                <div>
                  <h3>I want to try it first</h3>
                  <p>Filter five sample orders in your browser. No setup.</p>
                  <a href="./built-with-flashboard/#relay">
                    Built with FlashBoard · Relay
                  </a>
                  <a href="./built-with-flashboard/#pulsix-grid">
                    Pulsix Grid · meter readings
                  </a>
                  <a href="./multi-tenant-analytics/#example">Switch tenants</a>
                  <a href="./testing-embedded-analytics/#run">Test a metric</a>
                  <a href="#agent" onClick={() => skillOption.current?.click()}>
                    Build with an agent
                  </a>
                </div>
              </div>
            </section>
            <section id="agent" className="split start">
              <div>
                <span className="eyebrow">Optional · Claude Code or Codex</span>
                <h2>Give your agent a task.</h2>
                <p>
                  Work in your project with Node.js 22.20+. Choose the Skill for
                  a guided workflow or let your agent call the CLI directly.
                </p>
                <p>
                  <a href="./agent-friendly-embedded-bi/">
                    Compare MCP support
                  </a>
                  {" · "}
                  <a href="./zh/agent-friendly-embedded-bi/" lang="zh-Hans">
                    中文选型指南
                  </a>
                  <br />
                  <a href="./embedded-analytics-mcp/#connect">
                    Connect over MCP
                  </a>
                  . You can also{" "}
                  <a href={docs + "embedding"}>embed without an agent</a>.
                </p>
                <a className="text-link" href={docs + "quickstart"}>
                  Follow the quickstart <Icon name="arrow" />
                </a>
              </div>
              <div className="setup">
                <div
                  role="group"
                  aria-label="Installation method"
                  className="setup-options"
                >
                  <label>
                    <input
                      type="radio"
                      name="setup"
                      value="skill"
                      ref={skillOption}
                      defaultChecked
                    />
                    Agent Skill
                  </label>
                  <label>
                    <input type="radio" name="setup" value="cli" />
                    CLI only
                  </label>
                </div>
                <SetupSteps />
                <SetupSteps cli />
              </div>
            </section>
          </div>
          <RevenueStory />
          <Walkthrough />
          <ReviewStory />
          <section id="guides" aria-label="Embedding guides" className="guides">
            <span className="eyebrow">For developers</span>
            <h2>Embedding guides</h2>
            <div>
              {pages.map((p) => (
                <a key={p.slug} href={"./" + p.slug + "/"}>
                  <Figure slug={p.slug} />
                  <h3>{p.name}</h3>
                  <p>{p.intro}</p>
                  <Icon name="arrow" size={24} />
                </a>
              ))}
            </div>
          </section>
          <p className="project-source">
            Building for a customer?{" "}
            <a href="./templates/customer-portal/#workshop">
              Test a tenant switch
            </a>
            ,{" "}
            <a href="./testing-embedded-analytics/#workshop">
              check a refund in CI
            </a>{" "}
            or{" "}
            <a href={repo + "/blob/main/docs/DELIVERY.md"}>
              prepare a client handoff
            </a>
            .
          </p>
          <p className="project-source">
            FlashBoard embedded analytics is maintained at{" "}
            <a href={repo}>NexusFox88/FlashBoard</a>. Find the{" "}
            <a href={docs + "agent-embedding"}>agent integration</a> and the{" "}
            <a href={docs + "query-analytics"}>headless JavaScript API</a> in
            the official docs.{" "}
            <a href={docs + "explanations"}>Explain a number</a> or{" "}
            <a href={docs + "query-runtime#collect-operations"}>
              follow a query across restarts
            </a>
            . <a href={repo + "/tree/main/docs"}>Read on GitHub</a>.
          </p>
        </main>
      </div>
      <Footer />
    </>
  );
}
