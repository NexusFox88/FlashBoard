import React from "react";
import { Header, Footer } from "./showcase";
import { site } from "./content";
import { Report, type ReportId } from "../../../examples/starters/report";
import { templates, recipes } from "./recipes";

export function Starter({ slug }: { slug: string }) {
  const guide = recipes.find((r) => slug === "learn/" + r.slug + "/");
  const id = guide?.template ?? (slug.split("/")[1] as ReportId);
  const [title, summary, example, first, second] = templates[id];
  const href = "../../templates/" + id + "/";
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
        <h1>{guide?.title ?? title}</h1>
        <p className="lib-intro">{guide?.intro ?? summary}</p>
        {guide ? (
          <article>
            <h2>{guide.question}</h2>
            <p>{guide.body}</p>
            <pre tabIndex={0}>
              <code>{guide.code}</code>
            </pre>
            <h2>Check the result</h2>
            <p>{guide.check}</p>
            <p>{guide.edge}</p>
            <p>
              <a href={href}>Run the {title.toLowerCase()} →</a> ·{" "}
              <a href={"../../components/" + guide.component + "/"}>
                Install {guide.component}
              </a>
            </p>
            {"extra" in guide && (
              <p>
                <a href={"../../" + guide.extra}>
                  Verify access with a signed session →
                </a>
              </p>
            )}
          </article>
        ) : (
          <>
            <div className="studio-nav">
              <a href="project.tar.gz" download>
                Download React project ↓
              </a>
              {id === "customer-portal" ? (
                <a href="../../embedded-orders.tar.gz">
                  Download signed-in app ↓
                </a>
              ) : (
                <a href="#run">Run locally</a>
              )}
            </div>
            {block && <a href="#install">Install with shadcn ↓</a>}
            <Report id={id} />
            <article>
              <h2>Try it</h2>
              <p>{example}</p>
              {id === "customer-portal" && (
                <p>
                  The React project is a UI sandbox. For a real access test, use
                  the{" "}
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
              {block && (
                <>
                  <h2 id="install">Add to a React app</h2>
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
                        Pass finalized requests in day order. Keep provider keys
                        on the server. A retry with the same ID counts once.
                        Conflicting revisions stop the calculation. Prices are
                        USD per million tokens, excluding cache discounts and
                        tool charges.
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
                        Expected result · 1 request, 350,000 tokens, $1.00
                        estimated cost.
                      </p>
                    </>
                  ) : (
                    <>
                      <p>
                        Try a late response above. Check Pause responses and
                        switch accounts. The previous orders disappear
                        immediately. Resume to see the new account with no
                        market filter.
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
                        viewer’s orders. Bind each snapshot to the scope at
                        request time. Rotate the key on login, tenant or
                        permission changes. Clear both props on logout or
                        denial. The key protects against stale display and
                        grants no access.
                      </p>
                    </>
                  )}
                </>
              )}
              <h2 id="run">Run locally</h2>
              <p>
                Use Node 22.20+ and npm. The download includes the React
                components, synthetic data and a lockfile. No credentials
                required.
              </p>
              <pre tabIndex={0}>
                <code>{cmd}</code>
              </pre>
              <p>
                Replace the fixtures in <code>data.ts</code> with rows your
                backend already authorized. To use a single component, install{" "}
                <a href={"../../components/" + first + "/"}>{first}</a> or{" "}
                <a href={"../../components/" + second + "/"}>{second}</a>.
              </p>
            </article>
          </>
        )}
        <div className="studio-links">
          {recipes
            .filter((r) => r.template === id && r !== guide)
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
