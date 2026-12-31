import React from "react";
import { Header, Footer } from "./showcase";
import { tools, choices, sources, modes, toolPath, sections } from "./catalog";
import { repo, docs } from "./content";

type Entry = readonly [string, string, string];
const groups: Record<string, Entry[]> = {
  "Customer usage": [
    [
      "How do I give a customer a usage page?",
      "templates/ai-usage/",
      "Switch models and export the requests.",
    ],
    [
      "How many tokens did a model use?",
      "tools/ai-usage-dashboard/",
      "Paste a redacted usage array.",
    ],
    [
      "How do I avoid counting a retry twice?",
      "learn/react-token-cost/",
      "Replay eight events and locate the extra dollar.",
    ],
    ...sources.map(
      (s) =>
        [
          s.name + " · " + s.title,
          "integrations/" + s.id + "/",
          s.description,
        ] as const,
    ),
  ],
  "Embed in an existing product": [
    [
      "Where do I check a PostgreSQL tenant?",
      "nextjs-postgres-embedded-analytics/",
      "Inspect the Next.js server route.",
    ],
    [
      "How do I revoke an open iframe?",
      "multi-tenant-analytics/",
      "Check a second request after sign-out.",
    ],
    [
      "Can I use my own Recharts component?",
      "recharts-embedded-dashboard/",
      "Reuse a saved query.",
    ],
    [
      "How do I use shadcn/ui with Supabase?",
      "shadcn-dashboard-template/",
      "Open the sales dashboard.",
    ],
    [
      "Can I embed a single chart?",
      "react-embedded-analytics/",
      "Count the requests as filters change.",
    ],
    [
      "Can I reuse chart rows for an accessible table?",
      "learn/react-echarts-table/",
      "Switch views without querying again.",
    ],
    [
      "How do I keep two workspaces apart?",
      "templates/customer-portal/",
      "Replay a late response.",
    ],
    [
      "Should I build my own reporting service?",
      "compare/in-house/",
      "Compare code and maintenance costs.",
    ],
  ],
  "Build and review with an agent": [
    [
      "Can Codex build a dashboard from PostgreSQL?",
      "embedded-analytics-mcp/",
      "Connect an MCP client to a registered source.",
    ],
    [
      "How do I give Claude Code a working example?",
      docs + "agent-embedding",
      "Start with one permission-scoped chart.",
    ],
    [
      "How can I block a broken revenue formula?",
      "testing-embedded-analytics/",
      "Compare approved totals with a draft.",
    ],
    [
      "How do I roll back a metric change?",
      "analytics-as-code/",
      "Test stale approval and restore a release.",
    ],
    [
      "How do I trace a slow chart?",
      "embedded-analytics-observability/",
      "Follow a request ID to the backend.",
    ],
  ],
};
export const directories = Object.entries(sections).map(
  ([path, [name, intro]]) => ({ path, name, intro }),
);
export const integrationPages = sources.map((s) => ({
  path: "integrations/" + s.id + "/",
  name: s.name + " · " + s.title,
  intro: s.description,
}));
export const comparisonPages = choices.map((c) => ({
  path: "compare/" + c.id + "/",
  name: "FlashBoard vs " + c.name,
  intro: c.fit,
}));
export const toolPages = modes.map((id) => ({
  path: toolPath(id),
  name: tools[id][0],
  intro: tools[id][1],
  id,
}));
export const destinations = [
  ...toolPages,
  ...directories,
  ...integrationPages,
  ...comparisonPages,
];
export const films = [
  ["revenue-guard", "Catch a refund error before release"],
  ["one-chart", "Embed a single React chart"],
  ["revoke", "Revoke an open dashboard"],
  ["usage", "Inspect a spike in model usage"],
  ["studio/short", "Explore four dashboard templates"],
] as const;
export const diagrams = [
  [
    "browser",
    "Chart a local file",
    "CSV or JSON",
    "Local aggregation",
    "React snapshot",
  ],
  [
    "viewer",
    "Authorize an embed",
    "Signed-in customer",
    "Server policy",
    "Scoped chart",
  ],
  [
    "usage",
    "Reconcile model calls",
    "Workspace events",
    "Step ledger",
    "Usage report",
  ],
  [
    "review",
    "Review a change",
    "Draft metric",
    "Fixture checks",
    "Published release",
  ],
];
function List({ items, base = "../" }: { items: Entry[]; base?: string }) {
  return (
    <div className="shelf">
      {items.map(([name, path, intro]) => (
        <a key={path} href={path.startsWith("https://") ? path : base + path}>
          <strong>{name}</strong>
          <span>{intro}</span>
          <i aria-hidden="true">↗</i>
        </a>
      ))}
    </div>
  );
}
export function Directory({
  path,
  name,
  intro,
}: {
  path: string;
  name: string;
  intro: string;
}) {
  const items =
    path === "tools/"
      ? toolPages
      : path === "compare/"
        ? comparisonPages
        : integrationPages;
  return (
    <>
      <Header base="../" />
      <main className="directory">
        <div className="breadcrumb">
          <a href="../">FlashBoard</a> / Resources
        </div>
        <h1>{name}</h1>
        <p className="standfirst">{intro}</p>
        {path === "solutions/" ? (
          Object.entries(groups).map(([title, links]) => (
            <section key={title}>
              <h2>{title}</h2>
              <List items={links} />
            </section>
          ))
        ) : path === "media/" ? (
          <Gallery />
        ) : (
          <>
            {(path === "compare/" || path === "integrations/") && (
              <p>
                <a href="../flashboard-vs-drizzle-cube/">
                  FlashBoard vs Drizzle Cube in Next.js ↗
                </a>{" "}
                ·{" "}
                <a lang="zh-Hans" href="../zh/flashboard-vs-drizzle-cube/">
                  中文
                </a>
              </p>
            )}
            {path === "integrations/" && (
              <img
                className="pathway"
                src="../media/usage.svg"
                alt="Workspace events feed the step ledger and usage report"
              />
            )}
            <List items={items.map((s) => [s.name, s.path, s.intro])} />
            {path === "integrations/" && (
              <section>
                <h2>In-process analytics</h2>
                <p>
                  <a href="../sdk-sandbox/">SDK sandbox ↗</a> ·{" "}
                  <a lang="zh-Hans" href="../zh/sdk-sandbox/">
                    中文
                  </a>
                </p>
                <p>
                  <a href="../nextjs-embedded-analytics/">
                    Next.js with Drizzle or Prisma ↗
                  </a>
                  {" · "}
                  <a lang="zh-Hans" href="../zh/nextjs-embedded-analytics/">
                    中文
                  </a>
                </p>
                <p>
                  <a href="../built-with-flashboard/#node-sdk">
                    Node.js and React ↗
                  </a>
                  {" · "}
                  <a
                    lang="zh-Hans"
                    href="../zh/built-with-flashboard/#node-sdk"
                  >
                    中文
                  </a>
                </p>
                <p>
                  Reuse the application’s SQL pool and workspace permissions.
                  Try a support dashboard without deploying a BI server.
                </p>
              </section>
            )}
            {path === "integrations/" && (
              <section>
                <h2>Customer support</h2>
                <p>
                  <a href="../built-with-flashboard/#chatwoot">
                    Chatwoot order history ↗
                  </a>
                  {" · "}
                  <a
                    href="../zh/built-with-flashboard/#chatwoot"
                    lang="zh-Hans"
                  >
                    中文
                  </a>
                </p>
                <p>
                  See a customer’s PostgreSQL orders beside their conversation.
                  Try a local inbox with three customers and a cross-account
                  isolation check.
                </p>
              </section>
            )}
            {path === "compare/" && (
              <p>
                Each guide separates documented features from tests you can run.
                The <a href="../build-vs-embed/">in-house comparison</a>{" "}
                includes paired implementation measurements.
              </p>
            )}
          </>
        )}
        <div className="trails">
          {directories
            .filter((i) => i.path !== path)
            .map((i) => (
              <a key={i.path} href={"../" + i.path}>
                {i.name} ↗
              </a>
            ))}
        </div>
      </main>
      <Footer base="../" />
    </>
  );
}
const constraints: Record<string, string> = {
  metabase:
    "Map every guest parameter to an explicit field in each registered dataset. Before migrating, compare the export and dashboard totals after removing a field from one dataset.",
  embeddable:
    "Bring your own components with the headless client. A custom component still needs a query and a place in your application. A saved dashboard cannot run an arbitrary component bundle.",
  cube: "If Cube already owns the metric, keep its definition there. Connect a controlled result to the renderer, or materialize an approved view before registering it. Check both results at the same grain.",
  lightdash:
    "Inventory dashboard filters and model attributes first. A token for one product cannot be reused by the other. Test the replacement policy with both an allowed and a denied identity.",
  superset:
    "Budget for replacing any chart-specific plugins. Start with a table in each system and verify the same filtered rows before porting a visualization.",
  "in-house":
    "Run the refund change in both implementations. Track custom authorization and export logic separately from the lines that define the measure.",
};
export function Compare({ choice: c }: { choice: (typeof choices)[number] }) {
  return (
    <>
      <Header base="../../" />
      <main className="directory">
        <div className="breadcrumb">
          <a href="../">Compare</a> / {c.name}
        </div>
        <h1>FlashBoard vs {c.name}</h1>
        <p className="standfirst">
          {c.fit} That’s a reason to start with {c.name}.
        </p>
        <img
          className="pathway"
          src={"../../media/compare-" + c.id + ".svg"}
          alt={
            "FlashBoard uses a viewer grant. " +
            c.name +
            " uses " +
            c.path +
            "."
          }
        />
        <div className="two-paths">
          <section>
            <h2>{c.theme}</h2>
            <p>{c.mechanism}</p>
            <p>{c.trade}</p>
          </section>
          <section>
            <h2>FlashBoard viewer grants</h2>
            <p>{constraints[c.id]}</p>
            <p>
              The MIT distribution needs an operator. A single metadata writer
              limits horizontal scaling. For an app that already returns
              authorized rows, the React renderer alone may be enough.
            </p>
          </section>
        </div>
        <section>
          <h2>Run the same test on both</h2>
          <p>{c.check}</p>
          <ol>
            <li>
              Load two accounts with overlapping IDs. Check the first account’s
              $4,000 total and a $2,600 US filter against its exported rows. The
              other account owns $9,000.
            </li>
            <li>
              Switch accounts with the first request pending. Sign out, then
              retry a saved request. Record the rejection time and any remaining
              access window.
            </li>
            <li>
              Time installation and the first correct chart separately. Keep the
              same agent prompt and count changed files, manual edits, services,
              refresh requests and upgrade steps.
            </li>
          </ol>
          <a className="button primary" href="../../build-vs-embed/">
            Open the in-house comparison →
          </a>
        </section>
        <section>
          <h2>Check the evidence</h2>
          {c.id === "in-house" ? (
            <p>
              In the published SQLite exercise, the first Codex pass took 30.85
              seconds for direct SQL and 40.14 seconds for FlashBoard. These are
              single generation runs, excluding setup. The linked measurements
              also cover the refund change.
            </p>
          ) : (
            <p>
              The {c.name} notes summarize vendor documentation reviewed on
              December 28, 2026. The tests above are a proposed evaluation. We
              have no side-by-side runtime or pricing benchmark for this pair.
            </p>
          )}
          <div className="trails">
            <a href={c.ref}>
              {c.name} {c.id === "in-house" ? "code" : "reference"} ↗
            </a>
            <a href={c.price}>
              {c.id === "in-house"
                ? "Raw results"
                : c.id === "superset"
                  ? "Source and license"
                  : "Plan details"}{" "}
              ↗
            </a>
            {c.extra && <a href={c.extra}>Cube Core ↗</a>}
            <a href={docs + "readiness"}>Deployment limits ↗</a>
            <a href={repo + "/blob/main/LICENSE"}>FlashBoard license ↗</a>
          </div>
        </section>
      </main>
      <Footer base="../../" />
    </>
  );
}
function Gallery() {
  return (
    <>
      <section>
        <h2>Product films</h2>
        <div className="reels">
          {[
            ...films,
            ...modes.slice(1).map((id) => ["media/" + id, tools[id][0]]),
            ...sources.map((s) => ["media/" + s.id, s.name]),
          ].map(([key, name]) => (
            <figure key={key}>
              <video
                controls
                playsInline
                preload="none"
                aria-label={name}
                poster={
                  key.startsWith("media/")
                    ? "../" + key + ".jpg"
                    : "../" +
                      (key === "usage"
                        ? "media/usage-preview"
                        : key === "studio/short"
                          ? "studio/cover"
                          : key) +
                      ".jpg"
                }
                src={"../" + key + ".mp4"}
              >
                <track
                  kind="captions"
                  label="English"
                  srcLang="en"
                  src={"../" + key + ".vtt"}
                />
              </video>
              <figcaption>
                <a download href={"../" + key + ".mp4"}>
                  {name} ↓
                </a>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section>
        <h2>Diagrams</h2>
        {[
          ...diagrams.map(([id, name]) => [id, name]),
          ...choices.map((c) => ["compare-" + c.id, "FlashBoard vs " + c.name]),
        ].map(([id, name]) => (
          <details key={id}>
            <summary>{name}</summary>
            <a download href={"./" + id + ".svg"}>
              <img
                className="pathway"
                src={"./" + id + ".svg"}
                loading="lazy"
                alt={"Download " + name + " SVG"}
              />
            </a>
          </details>
        ))}
      </section>
      <section>
        <h2>Product images</h2>
        <p>
          Examples use synthetic data. The logo files have transparent
          backgrounds.
        </p>
        <div className="trails">
          <a download href="../logo.svg">
            Logo SVG ↓
          </a>
          <a download href="./logo.png">
            Logo PNG ↓
          </a>
        </div>
        <div className="reels">
          {[
            ...toolPages,
            ...integrationPages,
            directories.find((s) => s.path === "compare/")!,
          ].map((s) => {
            const id = s.path.split("/").at(-2);
            return (
              <figure key={id}>
                <a href={"../" + s.path}>
                  <img
                    width="1440"
                    height="960"
                    loading="lazy"
                    src={"./" + id + ".jpg"}
                    alt={s.name}
                  />
                </a>
                <figcaption>
                  <a download href={"./" + id + ".jpg"}>
                    Screenshot ↓
                  </a>{" "}
                  ·{" "}
                  <a download href={"./" + id + "-share.jpg"}>
                    Share image ↓
                  </a>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </section>
    </>
  );
}
