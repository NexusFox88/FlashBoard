import { Workshop } from "./workshop";
import React, { useEffect, useRef, useState } from "react";
import { docs, pages, repo, site } from "./content";
import { Header, Footer } from "./showcase";

export const testing = "testing-embedded-analytics";
export const operations = "embedded-analytics-observability";
export const sampleSource = repo + "/tree/main/examples/metric-review";
const download = site + "refund-test.tar.gz";
const chapters = [
  [0, "The $10 difference"],
  [18, "Blocked release"],
  [36, "Publish & undo"],
  [48, "Request ID"],
] as const;

function Film({ base }: { base: string }) {
  const player = useRef<HTMLVideoElement>(null);
  const [interactive, enable] = useState(false);
  const [started, start] = useState(false);
  useEffect(() => enable(true), []);
  function play(t: number) {
    const v = player.current!;
    start(true);
    v.currentTime = t;
    void v.play().catch(() => v.focus());
  }
  const src = base + "revenue-guard";
  const [chapter, setChapter] = useState(0);
  return (
    <figure className="case-film guard-film">
      <div className="guard-screen">
        <video
          ref={player}
          controls={!interactive || started}
          playsInline
          preload="none"
          width="1600"
          height="900"
          poster={src + ".jpg"}
          aria-label="Codex fixes a refund calculation in FlashBoard"
          onTimeUpdate={(e) =>
            setChapter(
              chapters.filter(([t]) => t <= e.currentTarget.currentTime)
                .length - 1,
            )
          }
        >
          <source src={src + ".mp4"} type="video/mp4" />
          <source src={src + ".webm"} type="video/webm" />
          <track
            kind="captions"
            src={src + ".vtt"}
            srcLang="en"
            label="English"
          />
        </video>
        {interactive && !started && (
          <button
            type="button"
            className="guard-play"
            aria-label="Play refund test"
            onClick={() => play(0)}
          >
            <svg width="18" height="18" aria-hidden="true" viewBox="0 0 18 18">
              <path fill="currentColor" d="M4 2L16 9L4 16Z" />
            </svg>
            Play · 1:00
          </button>
        )}
      </div>
      <div
        hidden={!interactive}
        className="guard-chapters"
        role="group"
        aria-label="Jump to chapter"
      >
        {chapters.map(([t, name], i) => (
          <button
            key={t}
            aria-current={chapter === i ? "step" : undefined}
            onClick={() => play(t)}
          >
            <span>0:{String(t).padStart(2, "0")}</span>
            {name}
          </button>
        ))}
      </div>
      <figcaption>
        60 seconds · Edited replay of a guided Codex CLI run with synthetic
        orders, live iframe captures and a separate operations check.
      </figcaption>
    </figure>
  );
}

export function RevenueStory() {
  return (
    <section className="guard-story" id="refunds">
      <span className="eyebrow">Testing a metric change</span>
      <h2>Would you catch a $10 error?</h2>
      <p>
        One pending refund slips into revenue. Watch FlashBoard block the
        release, Codex fix the formula and both customers see the right totals.
      </p>
      <Film base="./" />
      <div className="guard-links">
        <a href={"./" + testing + "/"}>Run the refund test →</a>
        <a href={"./" + operations + "/"}>Trace a query after restart →</a>
      </div>
    </section>
  );
}

const states = [
  [
    "All refunds",
    1120,
    455,
    "Blocked. Alpha is $10 short and Beta is $5 short. Neither pending refund belongs in January revenue.",
  ],
  [
    "Settled only",
    1130,
    460,
    "The amounts match. A change to the test suite still invalidates approval. Run the checks again before publishing.",
  ],
  [
    "Published",
    1130,
    460,
    "A fresh review passes. New sessions see $1,130 for Alpha and $460 for Beta.",
  ],
  [
    "Rollback",
    1200,
    460,
    "Both customers see gross revenue again. The orders and refunds remain in the database.",
  ],
] as const;
const accounts = [
  { shop: "Alpha", gross: 1200, settled: 70, pending: 10 },
  { shop: "Beta", gross: 460, settled: 0, pending: 5 },
];
function Order({ stage }: { stage: number }) {
  const [shop, setShop] = useState(0);
  const [finance, setFinance] = useState(true);
  const { gross, settled, pending } = accounts[shop];
  const total =
    gross - (stage === 3 ? 0 : settled) - (stage === 0 ? pending : 0);
  const csv = [
    "shop,order,gross,settled,pending,revenue",
    [accounts[shop].shop, 1, gross, settled, pending, total].join(","),
  ].join("\r\n");
  return (
    <details className="order-ledger">
      <summary>Inspect order #1 · sample merchant portal</summary>
      <div className="lab-tools">
        <label>
          Store{" "}
          <select
            value={shop}
            onChange={(e) => setShop(Number(e.target.value))}
          >
            <option value={0}>Alpha</option>
            <option value={1}>Beta</option>
          </select>
        </label>
        <label>
          Role{" "}
          <select
            value={finance ? "finance" : "support"}
            onChange={(e) => setFinance(e.target.value === "finance")}
          >
            <option value="finance">Finance</option>
            <option value="support">Support</option>
          </select>
        </label>
      </div>
      <dl>
        {finance && (
          <>
            <dt>Gross</dt>
            <dd>${gross}</dd>
            <dt>Settled refund</dt>
            <dd>${settled}</dd>
            <dt>Pending refund</dt>
            <dd>${pending}</dd>
          </>
        )}
        <dt>{stage < 2 ? "Proposed" : "Published"} revenue</dt>
        <dd>
          <b>${total}</b>
        </dd>
      </dl>
      {finance ? (
        <a
          download="order-1.csv"
          href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
        >
          Download order CSV ↓
        </a>
      ) : (
        <p>
          Support sees totals only. Order details and exports are unavailable.
        </p>
      )}
      <p>
        All rows here are fictional. Run the workshop to verify these
        permissions on a server.
      </p>
    </details>
  );
}
function Comparison() {
  const [step, select] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [, a, b, note] = states[step];
  return (
    <div className="guard-replay">
      <div
        hidden={!ready}
        className="guard-options"
        role="group"
        aria-label="Review stage"
      >
        {states.map(([label], i) => (
          <button
            aria-pressed={step === i}
            key={label}
            onClick={() => select(i)}
          >
            {label}
          </button>
        ))}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div className="guard-values">
          {[a, b].map((amount, i) => (
            <div key={i}>
              {i ? "Beta" : "Alpha"} · {step < 2 ? "Draft" : "Live"}
              <strong>
                {amount.toLocaleString("en-US", {
                  style: "currency",
                  currency: "USD",
                  maximumFractionDigits: 0,
                })}
              </strong>
            </div>
          ))}
        </div>
        <p>{note}</p>
      </div>
      {ready && <Order stage={step} />}
    </div>
  );
}
function Checks() {
  return (
    <>
      <section id="compare">
        <h2>Which refunds count?</h2>
        <p>
          Both customers have an order numbered 1. Alpha sold $1,200 and has a
          $70 settled refund and a $10 pending refund. Beta sold $460 with $5
          pending. Match refunds on both tenant and order ID. Subtract only
          settled refunds.
        </p>
        <p>
          Switch stages to replay the example in your browser. The Docker
          exercise below runs the actual checks.
        </p>
        <Workshop id="refund">
          <Comparison />
        </Workshop>
      </section>
      <section id="verification">
        <h2>Test the result against the ledger</h2>
        <p>
          The author changes one shared metric. Three charts depend on it. A
          separate verifier reads the original orders and refunds, independently
          of the proposed view. Here is the reference calculation for January.
        </p>
        <pre>
          <code>{`SELECT o.tenant, SUM(o.gross - COALESCE((
  SELECT SUM(r.amount) FROM refunds r
  WHERE r.tenant = o.tenant AND r.order_id = o.order_id
    AND r.state = 'settled'
    AND substr(r.created_utc, 1, 7) = o.month
), 0)) AS revenue
FROM orders o WHERE o.month = '2026-01'
GROUP BY o.tenant;`}</code>
        </pre>
        <p>
          The verifier compares live and draft across two tenants, two roles and
          three paths (summary, detail and CSV). Finance can inspect rows and
          export. Support can only read totals. The wrong draft fails six of
          twelve comparisons.
        </p>
        <h2>What blocks a publish?</h2>
        <p>
          <code>REVIEW_FAILED</code> stops the $1,120 draft. Codex changes the
          field from <code>pending</code> to <code>net</code>. All twelve checks
          pass. The exercise then changes the test suite. The server rejects the
          old approval with <code>REVIEW_SUITE_CHANGED</code> while live totals
          stay at $1,200 and $460.
        </p>
        <p>
          A fresh review allows publication. Rollback restores the previous
          definition. In your own project, keep the{" "}
          <a href={docs + "analytics-tests"}>expected results</a> and{" "}
          <a
            href={
              docs + "releases#require-independent-verification-on-the-server"
            }
          >
            verification credential
          </a>{" "}
          outside the author’s workspace.
        </p>
      </section>
    </>
  );
}
function Trace() {
  return (
    <>
      <section id="request">
        <h2>What survives a restart?</h2>
        <p>
          In this example a customer saw $1,130. After rollback the dashboard
          shows $1,200. Capture the original chart response’s{" "}
          <code>X-Request-ID</code> in your backend. The Docker example saves
          this ID, rolls back, restarts the service and looks up the original
          query outcome.
        </p>
        <p>
          Enable <code>OPERATIONS_RETENTION=20000</code> on the single writer
          before the incident. This keeps the latest 20,000 terminal events in
          the data directory. Collection defaults to off. It cannot recover
          events that were never recorded.
        </p>
        <h2>Match one request to one event</h2>
        <p>
          Use a dedicated backend collector with <code>operations:read</code>{" "}
          and <code>connectionIds: "*"</code>. It can read events across
          connections. Keep its credential out of the browser, the authoring
          agent and chat.
        </p>
        <pre>
          <code>{`const event = page.events.find(
  item => item.operationId === requestId
)
if (event) console.log(event.action, event.result)
// query completed`}</code>
        </pre>
        <p>
          Read <code>GET /api/operations</code> from the server and search each
          retained page. A completed query tells you the request succeeded. The
          journal omits raw SQL, rows and returned amounts. To check the value,
          compare the{" "}
          <a href={"../" + testing + "/"}>ledger and metric definition</a>{" "}
          separately.
        </p>
      </section>
      <section id="resume">
        <h2>Resume collection without counting a retry twice</h2>
        <ol>
          <li>
            Write events to your destination using <code>operationId</code> for
            deduplication. Save <code>stream</code> and <code>next</code> after
            the destination acknowledges the page.
          </li>
          <li>
            On restart, pass that stream and the saved offset as{" "}
            <code>after</code>. Read until you reach the high watermark. The
            example deliberately reads the first unacknowledged page twice.
          </li>
          <li>
            On HTTP 409 <code>OPERATIONS_GAP</code>, stop and reconcile the
            missing range. Silently starting over loses evidence.
          </li>
        </ol>
        <p>
          Use the{" "}
          <a href={docs + "query-runtime#collect-operations"}>
            collector example
          </a>{" "}
          for authenticated requests, cursor storage and error handling. Protect
          the data directory and export before replacing it.
        </p>
      </section>
    </>
  );
}
export function RevenueGuide({ ops }: { ops: boolean }) {
  const page = pages.find((p) => p.slug === (ops ? operations : testing))!;
  return (
    <>
      <Header base="../" />
      <main className="field-guide" data-revenue={String(ops)}>
        <div className="eyebrow">FlashBoard　/　{page.name}</div>
        <h1>{page.headline}</h1>
        <p className="lede">{page.intro}</p>
        <div className="case-links">
          <a className="button primary" href="#run">
            Run with Docker ↓
          </a>
          <a href={ops ? "#request" : "#compare"}>
            {ops ? "Find the event" : "Compare the totals"}
          </a>
        </div>
        {!ops && (
          <div id="watch">
            <Film base="../" />
          </div>
        )}
        {ops ? <Trace /> : <Checks />}
        <section id="run">
          <h2>Run the refund test locally</h2>
          <p>
            Use Docker in an empty directory. Download the{" "}
            <a href={download} download>
              SQLite example
            </a>{" "}
            and inspect the <a href={sampleSource}>source files</a>. No account,
            external database or model key is required.
          </p>
          <pre>
            <code>{`curl -fLO ${download}
mkdir refund-test
tar -xzf refund-test.tar.gz -C refund-test
cd refund-test
docker run --rm --network none \\
  -v "$PWD:/app/examples/metric-review:ro" \\
  ghcr.io/nexusfox88/flashboard:0.8.1-native \\
  node examples/metric-review/replay.mjs`}</code>
          </pre>
          <p>
            Expect two blocked publishes, a successful release of $1,130 and
            $460, then rollback to $1,200 and $460. The final check matches the
            original request after restart. A failed assertion exits nonzero.
          </p>
          <p>
            The script repeats the decisions without invoking Codex. The film
            uses a guided Codex session with a separate verifier and publisher.
            The service and temporary data disappear on exit.
          </p>
          {!ops && (
            <>
              <p>
                <a href="https://github.com/NexusFox88/flashboard-action/pull/1">
                  Compare two commits on GitHub
                </a>
                . The first deducts a pending refund. The second restores $10.
                The{" "}
                <a href="https://github.com/NexusFox88/flashboard-action">
                  reusable Action
                </a>{" "}
                checks the twelve viewer results plus downstream chart impact.
              </p>
              <h2 id="ci">Run one candidate in CI</h2>
              <p>
                From the extracted directory, test the proposed field against
                the independent ledger. This command checks the draft without
                publishing. Save the JUnit report as a private build artifact.
              </p>
              <pre>
                <code>{`docker run --rm --network none -e REVENUE_FIELD=net \\
  -v "$PWD:/app/examples/metric-review:ro" \\
  ghcr.io/nexusfox88/flashboard:0.8.1-native \\
  node --test --test-reporter=junit examples/metric-review/check.mjs \\
  > revenue.xml`}</code>
              </pre>
              <p>
                <code>net</code> passes all 12 checks. Change it to{" "}
                <code>pending</code> to see six failures and exit code 1. The
                first failing test, <code>alpha/finance/summary</code>,
                identifies the tenant, role and operation. This checks the
                sample ledger. For your own dashboard,{" "}
                <a href={docs + "analytics-tests"}>
                  bind the test to your own data snapshot
                </a>
                .
              </p>
            </>
          )}
          <div className="case-links">
            <a type="application/atom+xml" href={site + "cases.atom"}>
              Subscribe via Atom
            </a>
            <a href={"../" + (ops ? testing : operations) + "/"}>
              {ops
                ? "Watch the metric change"
                : "Trace the query after restart"}{" "}
              →
            </a>
            <a href="../analytics-as-code/">Review dependencies in Git →</a>
          </div>
        </section>
      </main>
      <Footer base="../" />
    </>
  );
}
