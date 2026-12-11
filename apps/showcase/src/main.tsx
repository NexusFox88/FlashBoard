import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { DashboardView } from "@flash_board/react";
import "@flash_board/react/styles.css";
import { dashboard, sampleClient } from "./sample";
import logo from "../../../docs/brand/logo-transparent.svg";
import "./style.css";
const repo = "https://github.com/NexusFox88/FlashBoard";
const guide = "https://flashboard.mintlify.site/quickstart";
const prompt =
  "Use the flashboard skill and my configured read-only data source to build a revenue dashboard. Inspect the real schema first, verify the queries, then embed the saved dashboard in my app with filtering, CSV export and my backend's user permissions. Keep credentials out of browser code and output.";
const install = "npx skills add NexusFox88/FlashBoard --skill flashboard";
function Copy({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState("");
  return (
    <span className="copy-wrap">
      <button
        className="copy"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus("Copied");
          } catch {
            setStatus("Select and copy the text below");
          }
        }}
      >
        {label}
      </button>
      <span role="status" className="copy-status">
        {status}
      </span>
    </span>
  );
}
function Sample() {
  return (
    <main className="sample-frame">
      <p className="sample-label">
        <span /> INTERACTIVE SAMPLE <span className="sample-separator">/</span>{" "}
        Browser data · no account or connection needed
      </p>
      <DashboardView dashboard={dashboard} client={sampleClient} />
      <p className="sample-foot">
        Real FlashBoard renderer. Sample data calculated in this browser. No
        live database, agent or authentication service is connected.
      </p>
    </main>
  );
}
function Showcase() {
  const [mode, setMode] = useState<"wide" | "compact">("wide");
  return (
    <>
      <nav className="site-nav">
        <a className="logo" href="./" aria-label="FlashBoard home">
          <img src={logo} alt="FlashBoard" />
        </a>
        <div>
          <a href="#try">Try it</a>
          <a href={guide}>Quickstart</a>
          <a className="nav-github" href={repo}>
            GitHub ↗
          </a>
        </div>
      </nav>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">
              <span /> OPEN-SOURCE EMBEDDED BI
            </p>
            <h1>
              Your agent builds it.
              <br />
              <em>Your app owns it.</em>
            </h1>
            <p className="lede">
              Give Claude or Codex a data source.
              <br />
              Ship an interactive dashboard inside your product.
            </p>
            <div className="hero-actions">
              <a className="button primary" href="#try">
                Try the dashboard <span>↘</span>
              </a>
              <a className="button secondary" href={guide}>
                Build with your data ↗
              </a>
            </div>
            <p className="hero-note">
              Your coding agent. Your infrastructure. No extra AI subscription.
            </p>
          </div>
          <aside className="prompt-card">
            <div className="prompt-top">
              <span className="prompt-dot" /> A TASK FOR YOUR CODING AGENT{" "}
              <span>01</span>
            </div>
            <p>
              “Build a revenue dashboard.
              <br />
              Let customers filter by market.
              <br />
              <strong>Embed it in our app.</strong>”
            </p>
            <div className="prompt-bottom">
              <span>Claude / Codex / your agent</span>
              <span>↵</span>
            </div>
            <div className="prompt-path">
              <span>Discover</span>
              <b>→</b>
              <span>Query</span>
              <b>→</b>
              <span>Embed</span>
            </div>
            <small>Example brief · bring your own agent</small>
          </aside>
        </section>
        <section id="try" className="try-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">LESS READING. MORE CLICKING.</p>
              <h2>This is what you ship.</h2>
              <p>Click a market. Filter the dashboard. Export the result.</p>
            </div>
            <div className="viewport-controls" aria-label="Preview width">
              <button
                aria-pressed={mode === "wide"}
                onClick={() => setMode("wide")}
              >
                Desktop
              </button>
              <button
                aria-pressed={mode === "compact"}
                onClick={() => setMode("compact")}
              >
                Compact
              </button>
            </div>
          </div>
          <div className={`demo-shell ${mode}`}>
            <div className="window-bar">
              <span className="window-dots">● ● ●</span>
              <span>your-app / analytics</span>
              <span className="embed-tag">IFRAME</span>
            </div>
            <iframe
              title="Interactive FlashBoard sample dashboard"
              src="./?embed=1"
              loading="eager"
            />
          </div>
          <p className="demo-caption">
            A real iframe using the production React renderer. Public sample
            data, processed locally.{" "}
            <a href="./?embed=1" target="_blank" rel="noreferrer">
              Open full screen ↗
            </a>
          </p>
        </section>
        <section className="value-grid">
          <article>
            <span>01 / AUTHOR</span>
            <h3>Use the agent you trust.</h3>
            <p>
              Claude or Codex discovers your schema and authors dashboard
              definitions through a JSON CLI. No separate agent platform to
              adopt.
            </p>
          </article>
          <article>
            <span>02 / EMBED</span>
            <h3>Keep it in your product.</h3>
            <p>
              Filters, charts, data details and CSV export arrive together.
              Embed with an iframe or render directly with React.
            </p>
          </article>
          <article>
            <span>03 / OWN</span>
            <h3>Your data stays yours.</h3>
            <p>
              Self-host the service. Your backend issues scoped sessions using
              your existing login and tenant rules.
            </p>
          </article>
        </section>
        <section className="start-section" id="start">
          <div>
            <p className="eyebrow">FROM DEMO TO YOUR DATA</p>
            <h2>
              One service.
              <br />
              Your next agent task.
            </h2>
            <p>
              The sample above runs without setup. For your real database, start
              the service and give your agent the generated integration guide.
            </p>
            <a className="text-link" href={guide}>
              Follow the three-step quickstart ↗
            </a>
            <p className="requirements">
              Skill installer: Node 22.20+. Real data: a running FlashBoard
              service.
              <br />
              Your agent can provision it with Docker Compose.
            </p>
          </div>
          <div className="start-panels">
            <div className="code-card">
              <header>
                <span>1. INSTALL THE SKILL</span>
                <Copy value={install} label="Copy commands" />
              </header>
              <pre>
                <code>{install}</code>
              </pre>
            </div>
            <div className="agent-card">
              <header>
                <span>2. GIVE YOUR AGENT A BRIEF</span>
                <Copy value={prompt} label="Copy prompt" />
              </header>
              <p>{prompt}</p>
            </div>
          </div>
        </section>
        <section className="final-cta">
          <div>
            <p className="eyebrow">DASHBOARDS ARE PART OF YOUR PRODUCT.</p>
            <h2>Build them that way.</h2>
          </div>
          <a className="button primary" href={guide}>
            Start with your data ↗
          </a>
        </section>
      </main>
      <footer>
        <img src={logo} alt="FlashBoard" />
        <span>Developer preview · v0.1.3 · MIT</span>
        <a href={`${repo}/blob/main/docs/PRODUCT_READINESS.md`}>
          Readiness & limitations
        </a>
        <a href={repo}>Source code ↗</a>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  new URLSearchParams(location.search).get("embed") === "1" ? (
    <Sample />
  ) : (
    <Showcase />
  ),
);
