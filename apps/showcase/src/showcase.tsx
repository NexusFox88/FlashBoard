import React, { useState } from "react";
import { repo, docs, pages } from "./content";
import { Market } from "./market";
import { version } from "../package.json";
const guide = docs + "quickstart";
const logo = "./logo.svg";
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
export function Showcase() {
  const [mode, setMode] = useState<"wide" | "compact">("wide");
  return (
    <>
      <nav className="site-nav">
        <a className="logo" href="./" aria-label="FlashBoard home">
          <img src={logo} alt="FlashBoard" />
        </a>
        <div>
          <a href="#guides">Guides</a>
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
              <span /> OPEN-SOURCE EMBEDDED ANALYTICS
            </p>
            <h1>
              Your agent builds it.
              <br />
              <em>Your app owns it.</em>
            </h1>
            <p className="lede">
              Build customer-facing dashboards with Claude Code or Codex. Use
              your own database, keep your login and embed with React or an
              iframe.
            </p>
            <div className="hero-actions">
              <a className="button primary" href="#try">
                Try the dashboard <span>↘</span>
              </a>
              <a className="button secondary" href="#start">
                Install the Skill ↓
              </a>
            </div>
            <p className="hero-note">
              MIT licensed · Self-hosted · Developer preview
            </p>
          </div>
          <Market />
        </section>
        <section id="try" className="try-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">INTERACTIVE DEMO</p>
              <h2>Explore the embedded dashboard</h2>
              <p>
                Enter US to filter revenue from $280,200 to $105,900. Inspect
                the chart and export a CSV.
              </p>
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
              src="./sample.html"
              loading="eager"
            />
          </div>
          <p className="demo-caption">
            A real iframe using the production React renderer. Public sample
            data, processed locally.{" "}
            <a href="./sample.html" target="_blank" rel="noreferrer">
              Open full screen ↗
            </a>
          </p>
        </section>
        <section
          id="guides"
          aria-label="Embedding guides"
          className="value-grid"
        >
          {pages.map((p, i) => (
            <article key={p.slug}>
              <span>
                0{i + 1} / {p.goal}
              </span>
              <h2>{p.name}</h2>
              <p>{p.intro}</p>
              <a className="text-link" href={"./" + p.slug + "/"}>
                Read the guide ↗
              </a>
            </article>
          ))}
        </section>
        <section className="start-section" id="start">
          <div>
            <p className="eyebrow">FROM DEMO TO YOUR DATA</p>
            <h2>Connect your coding agent</h2>
            <p>
              Install the FlashBoard Skill inside your project. Use the CLI or
              MCP with an existing service and a read-only data source.
            </p>
            <a className="text-link" href={guide}>
              Set up FlashBoard ↗
            </a>
            <p className="requirements">
              Skill installer: Node 22.20+. Real data: a running FlashBoard
              service.
              <br />
              You can run it locally with Docker Compose.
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
            <p className="eyebrow">DATA SOURCES</p>
            <h2>What can I connect?</h2>
          </div>
          <a className="button primary" href={docs + "data-sources"}>
            Browse database guides ↗
          </a>
        </section>
      </main>
      <footer>
        <img src={logo} alt="FlashBoard" />
        <span>Developer preview · v{version} · MIT</span>
        <a href={`${repo}/blob/main/docs/PRODUCT_READINESS.md`}>
          Readiness & limitations
        </a>
        <a href={docs + "mcp-integration"}>MCP</a>
        <a href={docs + "downloads"}>Downloads</a>
        <a href={repo}>Source code ↗</a>
      </footer>
    </>
  );
}
