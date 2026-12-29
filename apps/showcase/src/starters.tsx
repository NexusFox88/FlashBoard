import { InstallSnippet } from "./install-snippet";
import { npmUsageCommand, usageArchive, usageExample } from "./usage-install";
import { ClerkCheck, LangfuseCheck } from "./integration";
import { Workshop } from "./workshop";
import { Blog, Article } from "./journal";
import React from "react";
import { Header, Footer } from "./showcase";
import { site } from "./content";
import { Report, type ReportId } from "../../../examples/starters/report";
import { templates, recipes, pageSummaries } from "./recipes";

export function Starter({ slug }: { slug: string }) {
  const guide = recipes.find((r) => slug === "learn/" + r.slug + "/");
  if (slug === "blog/") return <Blog />;
  if (guide) return <Article story={guide} />;
  const id = slug.split("/")[1] as ReportId;
  const [title, summary, example, first, second] = templates[id];

  const block =
    id === "ai-usage"
      ? "ai-usage-dashboard"
      : id === "customer-portal"
        ? "multi-tenant-dashboard"
        : null;
  const cmd =
    "mkdir " +
    id +
    " && cd " +
    id +
    "\ncurl -fsSLO " +
    site +
    "templates/" +
    id +
    "/project.tar.gz\ntar xzf project.tar.gz && npm ci && npm run dev";
  return (
    <div data-starter={slug}>
      <Header base="../../" />
      <main className="library studio">
        <a href="../../components/#templates">← All dashboard templates</a>
        <h1>{title}</h1>
        <p className="lib-intro">{pageSummaries[id] ?? summary}</p>
        <div className="studio-nav">
          {id === "ai-usage" && <a href="#install">Install for React ↓</a>}
          {id === "customer-portal" && (
            <a href="#postgres">Run the SaaS starter ↓</a>
          )}
          <a href="project.tar.gz" download>
            Download React project ↓
          </a>
          {block ? (
            <a href="#shadcn">Copy with shadcn</a>
          ) : (
            <a href="#run">Run locally</a>
          )}
          {id === "ai-usage" && <a href="#langfuse">Check Langfuse costs</a>}
          {id === "customer-portal" && <a href="#clerk">Test Clerk access</a>}
        </div>
        {id === "ai-usage" || id === "customer-portal" ? (
          <Workshop id={id}>
            <Report id={id} />
          </Workshop>
        ) : (
          <Report id={id} />
        )}
        <article>
          <h2>Try it</h2>
          <p>{example}</p>
          {id === "customer-portal" && (
            <p>
              The React project is a UI sandbox. For a real access test, use the{" "}
              <a href="../../multi-tenant-analytics/">
                login and revocation walkthrough
              </a>{" "}
              or{" "}
              <a href="../../nextjs-postgres-embedded-analytics/">
                Next.js with PostgreSQL
              </a>
              .
            </p>
          )}
          {id === "customer-portal" && (
            <section id="postgres">
              <h2>Run a signed-in SaaS with PostgreSQL</h2>
              <p>
                Start in an empty directory with Node 24 and Docker Compose. The{" "}
                <a href="../tenant-starter/project.tar.gz" download>
                  starter archive
                </a>{" "}
                includes the host application, local accounts and database
                setup. It runs the published FlashBoard service.
              </p>
              <InstallSnippet
                label="Terminal"
                text={`curl -fsSLO ${site}templates/tenant-starter/project.tar.gz
tar xzf project.tar.gz
npm ci && npm start`}
              />
              <p>
                Set temporary passwords for Alex and Sam. Sign in as Alex and
                switch between Studio North ($4,000) and Paper Supply ($9,000).
                In a private window, sign in as Sam. Only Studio North is
                available. Return to that workspace as Alex and choose{" "}
                <strong>Revoke access</strong>. Sam’s open dashboard should
                disappear and its previous session should stop working.
              </p>
              <p>
                For the automated check, stop the app, run{" "}
                <code>npx playwright install chromium</code> and then{" "}
                <code>npm test</code>. See the{" "}
                <a href="https://github.com/NexusFox88/FlashBoard/tree/main/examples/tenant-starter">
                  source and setup guide
                </a>{" "}
                before connecting your own identity provider.
              </p>
            </section>
          )}
          {id === "ai-usage" && (
            <>
              <h2 id="install">Add to a React app</h2>
              <p>
                <a href="../../built-with-flashboard/">
                  Run Relay with AI SDK, PostgreSQL and two signed-in users →
                </a>
              </p>
              <p>
                Install the standalone component in React 18.2 or 19. It uses
                your data and makes no network requests. You only need React and
                a bundler that imports CSS.
              </p>
              <InstallSnippet label="Terminal" text={npmUsageCommand} />
              <InstallSnippet label="Usage.tsx" text={usageExample} />
              <details>
                <summary>Reproduce the original 0.1.0 sample</summary>
                <InstallSnippet
                  label="Legacy archive"
                  text={"npm install " + site + usageArchive}
                />
              </details>
              <p>
                Render <code>&lt;Usage /&gt;</code>. The repeated event counts
                once. You should see 350,000 tokens and $1 in estimated cost.
                Replace the sample with rows authorized by your backend.{" "}
                <a href={"../../" + usageArchive + ".sha256"}>
                  Legacy 0.1.0 archive checksum
                </a>
                .
              </p>
            </>
          )}
          {block && (
            <>
              <h2 id="shadcn">
                <span id={id === "customer-portal" ? "install" : undefined}>
                  Copy the source with shadcn
                </span>
              </h2>
              <p>
                Run this in an app configured for shadcn. The CLI copies the
                source into your project. No FlashBoard server required.
              </p>
              <pre tabIndex={0}>
                <code>
                  {"npx shadcn@latest add NexusFox88/FlashBoard/" + block}
                </code>
              </pre>
              {id === "ai-usage" ? (
                <>
                  <p>
                    Pass finalized requests in day order. Keep provider keys on
                    the server. A retry with the same ID counts once.
                    Conflicting revisions stop the calculation. Prices are USD
                    per million tokens, excluding cache discounts and tool
                    charges.
                  </p>
                  <pre tabIndex={0}>
                    <code>{`import { AIUsageDashboard } from "@/components/ai-usage-dashboard"
import "@/components/report.css"

export function Usage() {
  const event = { id: "r1", model: "Swift", day: "Mon",
    input: 300000, output: 50000 }
  return <AIUsageDashboard requests={[event, event]}
    prices={{ Swift: { input: 2, output: 8 } }} />
}`}</code>
                  </pre>
                  <p>
                    Expected result · 1 request, 350,000 tokens, $1.00 estimated
                    cost.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Try a late response above. Check Pause responses and switch
                    accounts. The previous orders disappear immediately. Resume
                    to see the new account with no market filter.
                  </p>
                  <pre tabIndex={0}>
                    <code>{`import { MultiTenantDashboard } from "@/components/multi-tenant-dashboard"
import "@/components/report.css"

export function Orders() {
  const snapshot = { scopeKey: "session-1", orders: [
    { id: "A1", market: "US", amount: 1600 }
  ] }
  return <MultiTenantDashboard scopeKey="session-1" snapshot={snapshot} />
}`}</code>
                  </pre>
                  <p>
                    Authorize every request on the server. Return only that
                    viewer’s orders. Bind each snapshot to the scope at request
                    time. Rotate the key on login, tenant or permission changes.
                    Clear both props on logout or denial. The key protects
                    against stale display and grants no access.
                  </p>
                </>
              )}
            </>
          )}
          {id === "ai-usage" && <LangfuseCheck />}
          {id === "customer-portal" && <ClerkCheck />}
          <h2 id="run">Run locally</h2>
          <p>
            Use Node 22.20+ and npm. The download includes the React components,
            synthetic data and a lockfile. No credentials required.
          </p>
          <pre tabIndex={0}>
            <code>{cmd}</code>
          </pre>
          <p>
            Replace the fixtures in <code>data.ts</code> with rows your backend
            already authorized. To use a single component, install{" "}
            <a href={"../../components/" + first + "/"}>{first}</a> or{" "}
            <a href={"../../components/" + second + "/"}>{second}</a>.
          </p>
        </article>
        <div className="studio-links">
          {recipes
            .filter((r) => r.template === id)
            .map((r) => (
              <a key={r.slug} href={"../../learn/" + r.slug + "/"}>
                {r.title} →
              </a>
            ))}
        </div>
      </main>
      <Footer base="../../" />
    </div>
  );
}
