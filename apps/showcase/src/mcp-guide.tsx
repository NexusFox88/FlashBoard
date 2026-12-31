import React, { useState } from "react";
import { registryVersion as cliVersion } from "../../../packages/cli/package.json";
import { docs, pages, repo } from "./content";
import { Header, Footer, Copy } from "./showcase";

const launch = {
  command: "node",
  args: [
    "--env-file=/absolute/private/flashboard.env",
    "/absolute/app/node_modules/@flash_board/cli/dist/index.js",
    "mcp",
  ],
};
const config = JSON.stringify({ mcpServers: { flashboard: launch } }, null, 2);
const toml =
  '[mcp_servers.flashboard]\ncommand = "node"\nargs = [\n' +
  launch.args.map((a) => "  " + JSON.stringify(a) + ",").join("\n") +
  "\n]";
const tasks = [
  [
    "embedded-analytics",
    "Build a customer dashboard",
    "Discover the source, check the numbers and mount an iframe.",
  ],
  [
    "react-chart",
    "Add one React chart",
    "Render a saved chart and count its queries.",
  ],
  [
    "multi-tenant",
    "Test tenant isolation",
    "Replay an old session after logout and verify CSV access.",
  ],
  [
    "analytics-as-code",
    "Review a metric in Git",
    "Find dependencies and compare a private draft with live totals.",
  ],
];
function Snippet({ text, label }: { text: string; label: string }) {
  return (
    <div className="mcp-code">
      <pre>
        <code>{text}</code>
      </pre>
      <Copy value={text} label={"Copy " + label} />
    </div>
  );
}
export function McpGuide() {
  const [region, setRegion] = useState("All");
  const sales = [
    ["US", 2600],
    ["GB", 1400],
  ] as const;
  const selected = sales.filter(
    ([name]) => region === "All" || name === region,
  );
  const money = (n: number) => "$" + n.toLocaleString("en-US");
  return (
    <>
      <Header base="../" />
      <main className="field-guide mcp-guide">
        <div className="eyebrow">FlashBoard　/　Model Context Protocol</div>
        <h1>{pages[4].headline}</h1>
        <p className="lede">
          Give Codex or Claude Code the tools to query a database, check a
          metric and embed a dashboard in your app. Your backend decides what
          each customer can see.
        </p>
        <p>
          Already have a database?{" "}
          <a href={docs + "agent-embedding"}>
            Register it outside the agent session
          </a>{" "}
          and let the agent work with a connection ID.
        </p>
        <div className="case-links">
          <a className="button primary" href="#connect">
            Connect your agent ↓
          </a>
          <a href={docs + "mcp-integration"}>Tool reference ↗</a>
        </div>
        <div className="mcp-pair">
          <div>
            <span className="eyebrow">Agent request</span>
            <p>
              “Show revenue by country in the customer portal. Check the US
              total before embedding it.”
            </p>
            <code>flashboard_catalog</code>
            <code>flashboard_query_validate</code>
            <code>flashboard_dashboard_create</code>
          </div>
          <div>
            <div className="mcp-switch" role="group" aria-label="Sample market">
              {["All", "US", "GB"].map((r) => (
                <button
                  type="button"
                  key={r}
                  aria-pressed={region === r}
                  onClick={() => setRegion(r)}
                >
                  {r}
                </button>
              ))}
            </div>
            <small>Acme revenue</small>
            <strong role="status">
              {money(selected.reduce((n, [, v]) => n + v, 0))}
            </strong>
            {sales.map(([r, n]) => (
              <div
                key={r}
                className="mcp-bar"
                data-dim={region !== "All" && region !== r}
              >
                {r}
                <span>
                  <i style={{ width: (n / 2600) * 100 + "%" }} />
                </span>
                {money(n)}
              </div>
            ))}
          </div>
        </div>
        <p className="mcp-note">
          Illustrative tool calls and local sample orders. No live connection.{" "}
          <a href="../multi-tenant-analytics/">Run the two-account example →</a>
        </p>
        <section id="plugin">
          <h2>Install the agent plugin</h2>
          <p>
            In Claude Code, load five skills and the MCP launcher together.{" "}
            <a href="https://github.com/NexusFox88/FlashBoard/tree/main/plugins/flashboard">
              Set up the private profile first
            </a>
            . Skip the manual connection below if you use the plugin.
          </p>
          <Snippet
            text={
              "/plugin marketplace add NexusFox88/FlashBoard\n/plugin install flashboard@flashboard-tools\n/reload-plugins"
            }
            label="Claude Code plugin"
          />
        </section>
        <section id="connect">
          <h2>Connect a local MCP client</h2>
          <p>
            Start a <a href={docs + "installation"}>FlashBoard service</a> and
            register a read-only source. Install the compatible CLI in the app
            with Node 22.20 or newer. It speaks MCP over stdio. MCP never
            enrolls you. It respects the{" "}
            <a href={docs + "cli#optional-usage-reporting"}>
              CLI usage preference
            </a>{" "}
            and DO_NOT_TRACK.
          </p>
          <Snippet
            text={"npm install @flash_board/cli@" + cliVersion}
            label="CLI install"
          />
          <p>
            In a private file outside Git, set <code>FLASHBOARD_URL</code> and{" "}
            <code>FLASHBOARD_TOKEN</code> for a{" "}
            <a href={docs + "service-credentials"}>scoped author</a>. For
            exports or session files, set <code>FLASHBOARD_MCP_OUTPUT_DIR</code>{" "}
            to an existing private directory.
          </p>
          <p>
            Replace both absolute paths below. Keep credentials out of client
            configuration and prompts. Restart your client and call{" "}
            <code>flashboard_health</code>, then{" "}
            <code>flashboard_connections_list</code>.
          </p>
          <details open>
            <summary>Codex · config.toml</summary>
            <Snippet text={toml} label="Codex configuration" />
          </details>
          <details>
            <summary>Claude Code · .mcp.json</summary>
            <Snippet text={config} label="Claude Code configuration" />
          </details>
          <p className="case-note">
            <a href="https://registry.modelcontextprotocol.io/v0.1/servers/io.github.NexusFox88%2Fflashboard/versions/latest">
              Official MCP Registry
            </a>{" "}
            · <a href={repo + "/blob/main/server.json"}>server.json</a> ·{" "}
            <a href={docs + "registry-publishing"}>
              Verify the published package
            </a>
          </p>
        </section>
        <section id="skills">
          <h2>Give the agent a specific job</h2>
          <p>
            If a tool returns an authorization error,{" "}
            <a href={docs + "skill-recovery"}>check the recovery steps</a>{" "}
            before retrying a write.
          </p>
          <p>
            MCP exposes tools. A Skill tells the agent when to use them and what
            to verify. Pick one workflow, or use the{" "}
            <a href="../#agent">general Skill</a> for setup and troubleshooting.
          </p>
          {tasks.map(([id, title, detail]) => (
            <details key={id}>
              <summary>{title}</summary>
              <p>{detail}</p>
              <Snippet
                label={id + " install"}
                text={
                  "npx skills add NexusFox88/FlashBoard --skill flashboard-" +
                  id
                }
              />
              <a href={repo + "/tree/main/skills/flashboard-" + id}>
                Review the Skill ↗
              </a>
            </details>
          ))}
          <p className="case-note">
            Review the source and{" "}
            <a href="https://www.skills.sh/nexusfox88/flashboard/flashboard/security/snyk">
              general Skill security report
            </a>{" "}
            before installation. The report covers the named Skill only.
          </p>
        </section>
        <section>
          <h2>Check the result as a customer</h2>
          <p>
            Ask the agent to compare a filtered total against an independent
            read-only query. A successful author query alone cannot prove tenant
            isolation.
          </p>
          <p>
            Issue a short-lived viewer session from the authenticated backend.
            Check the <a href="../react-embedded-analytics/">React chart</a> or
            iframe, download the filtered CSV, then log out and verify the old
            session fails. Never send an author credential to the browser.
          </p>
          <p>
            Already have authorized rows? Start from a{" "}
            <a href="../components/#templates">React dashboard template</a> and
            verify the sample calculations before connecting a query.
          </p>
          <a href="../analytics-as-code/">
            Preview the next metric change privately →
          </a>
        </section>
      </main>
      <Footer base="../" />
    </>
  );
}
