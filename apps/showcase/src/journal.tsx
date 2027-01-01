import React, { useState, useEffect } from "react";
import { Header, Footer, Copy } from "./showcase";
import {
  AggregateTrace,
  Dispatch,
  Scope,
  Stages,
  WindowPlot,
  ReceiptPlot,
} from "./observations";
import { recipes } from "./recipes";
import {
  activity,
  events,
  orders,
  plans,
  prices,
  receipts,
  requests,
  steps,
} from "../../../examples/starters/data";
import { meter } from "../../../examples/components/meter";
import { monthly } from "../../../examples/components/saas-overview";
import { retention } from "../../../examples/components/cohort";
import { conversions } from "../../../examples/components/funnel";
import { ResultView } from "../../../examples/next-postgres/app/result-view";
import { MultiTenantDashboard } from "../../../examples/components/multi-tenant-dashboard";

type Story = (typeof recipes)[number];
const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });
function Ledger({
  plot,
  label,
  amount,
  rows,
}: {
  plot: React.ReactNode;
  label: string;
  amount: string;
  rows: [string, string][];
}) {
  return (
    <div aria-live="polite" aria-atomic="true">
      <div className="reading">
        {label}
        <strong>{amount}</strong>
      </div>
      {plot}
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
function Example({ story }: { story: Story }) {
  const [choice, set] = useState(0);
  const [ready, enable] = useState(false);
  useEffect(() => enable(true), []);
  function options(labels: string[]) {
    return (
      <div role="group" aria-label={story.topic}>
        {labels.map((label, i) => (
          <button
            type="button"
            key={label}
            aria-pressed={choice === i}
            onClick={() => set(i)}
          >
            {label}
          </button>
        ))}
      </div>
    );
  }
  function result() {
    switch (story.slug) {
      case "react-token-cost": {
        const deliveries = requests.map((r, i) =>
          i !== 1
            ? r
            : choice === 1
              ? { ...r, id: "r8" }
              : choice === 2
                ? { ...r, input: r.input + 1 }
                : r,
        );
        let calls;
        try {
          calls = meter(deliveries, prices);
        } catch (e) {
          if (
            !(e instanceof Error && e.message.startsWith("Conflicting request"))
          )
            throw e;
          return (
            <Ledger
              plot={<Dispatch deliveries={deliveries} conflict />}
              label="Request r1"
              amount="Check input"
              rows={[
                ["First delivery", "300,000"],
                ["Second delivery", "300,001"],
                ["Estimated total", "Withheld"],
              ]}
            />
          );
        }
        const spend = (model: string) =>
          calls.reduce((n, r) => n + (r.model === model ? r.cost : 0), 0);
        return (
          <Ledger
            plot={<Dispatch deliveries={deliveries} />}
            label="Estimated cost"
            amount={usd(spend("Swift") + spend("Atlas"))}
            rows={[
              ["Billable requests", String(calls.length)],
              ["Swift", usd(spend("Swift"))],
              ["Atlas", usd(spend("Atlas"))],
            ]}
          />
        );
      }
      case "tenant-safe-react-dashboard": {
        const scopeKey = choice === 3 ? null : choice === 0 ? "Ada" : "Ben";
        const owner = choice === 2 ? "Ben" : "Ada";
        return (
          <div aria-live="polite">
            <Scope account={scopeKey} response={scopeKey ? owner : null} />
            <MultiTenantDashboard
              scopeKey={scopeKey}
              snapshot={
                scopeKey
                  ? {
                      scopeKey: owner,
                      orders: orders.filter(
                        (r) =>
                          r.account === owner &&
                          (owner === "Ben" || r.market === "US"),
                      ),
                    }
                  : null
              }
            />
          </div>
        );
      }
      case "react-saas-mrr": {
        const include = (r: { plan: string }) =>
          choice === 0 || r.plan === (choice === 1 ? "Pro" : "Team");
        const mrr = monthly(plans.filter(include))!.total;
        const cash = receipts
          .filter(include)
          .reduce((n, r) => n + r.amounts[5], 0);
        return (
          <Ledger
            plot={<ReceiptPlot mrr={mrr} cash={cash} />}
            label="June cash above MRR"
            amount={usd(cash - mrr)}
            rows={[
              ["June receipts", usd(cash)],
              ["Monthly recurring revenue", usd(mrr)],
            ]}
          />
        );
      }
      case "react-cohort-retention": {
        const rows = retention(activity, choice ? "2026-01-26" : "2026-01-19");
        const rate = (r: (typeof rows)[number]) =>
          r.retained === null
            ? "Pending"
            : Math.round((100 * r.retained) / r.users) + "%";
        return (
          <Ledger
            plot={<WindowPlot rows={rows} />}
            label="January 12 cohort"
            amount={rate(rows[1])}
            rows={rows.map((r) => [
              r.start +
                " · " +
                r.users +
                (r.users === 1 ? " signup" : " signups"),
              rate(r),
            ])}
          />
        );
      }
      case "react-conversion-funnel": {
        const firstPayment = events.find(
          (e) => e.user === "A" && e.step === "Pay",
        );
        const subset = events.filter((e) => {
          if (e.step !== "Pay") return true;
          if (choice === 1) return e.user !== "A" || e === firstPayment;
          if (choice === 2) return e.user !== "D";
          return true;
        });
        const stages = conversions(steps, subset);
        return (
          <Ledger
            plot={<Stages stages={stages} events={subset} />}
            label="Visit to payment"
            amount={stages[2].total + "%"}
            rows={[
              [
                "Payment events",
                String(subset.filter((e) => e.step === "Pay").length),
              ],
              ["Visitors", String(stages[0].count)],
              ["Converted buyers", String(stages[2].count)],
            ]}
          />
        );
      }
      case "react-echarts-table": {
        const rows = ["US", "GB"].map((market) => ({
          market,
          value: orders
            .filter((r) => r.account === "Ada" && r.market === market)
            .reduce((n, r) => n + r.amount, 0),
        }));
        return (
          <ResultView
            label="Sales"
            rows={rows}
            columns={["Market", "USD"]}
            cells={(r) => [r.market, usd(r.value)]}
          >
            {rows.map((r) => (
              <div key={r.market} className="note-bar">
                <span>{r.market}</span>
                <i style={{ width: r.value / 26 + "%" }} />
                <strong>{usd(r.value)}</strong>
              </div>
            ))}
          </ResultView>
        );
      }
    }
  }
  const controls = {
    "react-token-cost": ["Replay", "New call", "Revision"],
    "tenant-safe-react-dashboard": [
      "Ada · US",
      "Switch to Ben",
      "Ben loaded",
      "Sign out",
    ],
    "react-saas-mrr": ["All plans", "Pro", "Team"],
    "react-cohort-retention": ["Jan 19", "Jan 26"],
    "react-conversion-funnel": [
      "All events",
      "Remove repeat",
      "Remove early payment",
    ],
    "react-echarts-table": [],
  }[story.slug];
  return (
    <fieldset
      disabled={!ready}
      className="note-demo"
      aria-label="Interactive example"
    >
      {controls.length > 0 && options(controls)}
      {result()}
    </fieldset>
  );
}

export function Blog() {
  const [lead, ...rest] = recipes;
  return (
    <div data-starter="blog/">
      <Header base="../" />
      <main className="journal">
        <div className="note-head">
          <h1>Engineering blog</h1>
          <a href="../guides.atom">Atom feed ↗</a>
        </div>
        <div className="note-link">
          <span>Recharts · PostgreSQL</span>
          <div>
            <h2>
              <a href="../recharts-platform-ranking/">
                The winner your top 10 left out
              </a>
            </h2>
            <p>
              Mina ranks eleventh overall and first on Forum. Switch platforms
              to see when a working filter gives you the wrong leaderboard.
            </p>
          </div>
          <a href="../zh/recharts-platform-ranking/" lang="zh-Hans">
            中文 ↗
          </a>
        </div>
        <div className="note-link">
          <span>Next.js · PostgreSQL</span>
          <div>
            <h2>
              <a href="../flashboard-vs-drizzle-cube/">
                FlashBoard vs Drizzle Cube on the same activity log
              </a>
            </h2>
            <p>
              Two filters each return 26 events. Only 25 belong in the report.
              Reproduce both routes or{" "}
              <a href="../sdk-sandbox/">inspect the SQL in your browser</a>.
            </p>
          </div>
          <a href="../zh/flashboard-vs-drizzle-cube/" lang="zh-Hans">
            中文 ↗
          </a>
        </div>
        <div className="note-link">
          <span>Built with FlashBoard</span>
          <div>
            <h2>
              <a href="../built-with-flashboard/">
                Why two deliveries should cost the same as one
              </a>
            </h2>
            <p>
              Run Relay with AI SDK and PostgreSQL. Follow a request ID from
              inference to a multi-tenant React dashboard.
            </p>
          </div>
          <a href="../zh/built-with-flashboard/" lang="zh-Hans">
            中文 ↗
          </a>
        </div>
        <div className="note-link">
          <span>Embedded BI</span>
          <div>
            <h2>
              <a href="../agent-friendly-embedded-bi/">
                Can a coding agent create a dashboard?
              </a>
            </h2>
            <p>
              Four orders, two tenants and three MCP servers. Compare
              FlashBoard, Superset and Metabase.
            </p>
          </div>
          <a href="../zh/agent-friendly-embedded-bi/" lang="zh-Hans">
            中文 ↗
          </a>
        </div>
        <section className="note-lead">
          <div>
            <span>{lead.topic}</span>
            <h2>
              <a href={"../learn/" + lead.slug + "/"}>{lead.title}</a>
            </h2>
            <p>{lead.intro}</p>
            <a href={"../learn/" + lead.slug + "/"}>Trace the extra charge →</a>
          </div>
          <Example story={lead} />
        </section>
        {rest.map((story) => (
          <a
            key={story.slug}
            className="note-link"
            href={"../learn/" + story.slug + "/"}
          >
            <span>{story.topic}</span>
            <div>
              <h2>{story.title}</h2>
              <p>{story.intro}</p>
            </div>
            <b aria-hidden="true">↗</b>
          </a>
        ))}
      </main>
      <Footer base="../" />
    </div>
  );
}

export function Article({ story }: { story: Story }) {
  const href = "../../templates/" + story.template + "/";
  const block =
    story.component === "sales-analytics"
      ? "multi-tenant-dashboard"
      : story.component === "result-switch"
        ? "result-switch"
        : null;
  const next = recipes[(recipes.indexOf(story) + 1) % recipes.length];
  const cmd = block && "npx shadcn@4.24.1 add NexusFox88/FlashBoard/" + block;
  return (
    <div data-starter={"learn/" + story.slug + "/"}>
      <Header base="../../" />
      <main className="journal note">
        <article>
          <div className="note-meta">
            <a href="../../blog/">Engineering blog</a> / {story.topic}
          </div>
          <h1>{story.title}</h1>
          <p className="deck">{story.intro}</p>
          <h2>{story.heading}</h2>
          <p>{story.opening}</p>
          <figure>
            <Example story={story} />
            <figcaption>{story.experiment}</figcaption>
          </figure>
          {story.slug === "react-echarts-table" && <AggregateTrace />}
          <h2>{story.method}</h2>
          <p>{story.explanation}</p>
          {block ? (
            <>
              <p>
                In a React project configured for shadcn, run this command. Save
                the example as a TSX component and render it on a page.
              </p>
              <pre tabIndex={0}>
                <code>{cmd}</code>
              </pre>
            </>
          ) : (
            <p>
              Download the{" "}
              <a href={href + "project.tar.gz"}>sample React project</a>. With
              Node 22.20 or later, run <code>npm ci</code> in the extracted
              folder. Save{" "}
              <a href="./check.ts" download>
                check.ts
              </a>{" "}
              beside <code>data.ts</code> and run <code>npx tsx check.ts</code>.
            </p>
          )}
          <div className="note-code">
            <div>
              {block ? "Example.tsx" : "check.ts"}
              <Copy label="Copy example" value={story.code} />
            </div>
            <pre tabIndex={0}>
              <code>{story.code}</code>
            </pre>
          </div>
          <p>{story.check}</p>
          <h2>{story.challenge[0]}</h2>
          <p>{story.challenge[1]}</p>
          <h2>{story.edgeTitle}</h2>
          <p>{story.edge}</p>
          <p>
            {"extra" in story ? (
              <a href={"../../" + story.extra}>{story.more} →</a>
            ) : (
              <a href={href}>Explore the full dashboard →</a>
            )}
          </p>
          {story.slug === "react-token-cost" && (
            <p>
              <a href={href + "#langfuse"}>
                Find a one-token mismatch with Langfuse →
              </a>
            </p>
          )}
          {story.slug === "tenant-safe-react-dashboard" && (
            <p>
              <a href={href + "#clerk"}>Test a Clerk organization switch →</a>{" "}
              <a href={href}>
                Try the delayed response in the customer portal →
              </a>{" "}
              <a href="https://flashboard.mintlify.app/agent-embedding#reproduce-the-boundary">
                Run the server checks →
              </a>
            </p>
          )}
        </article>
        <a className="note-next" href={"../" + next.slug + "/"}>
          <span>Read next</span>
          {next.title} →
        </a>
      </main>
      <Footer base="../../" />
    </div>
  );
}
