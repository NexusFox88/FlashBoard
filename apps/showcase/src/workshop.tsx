import React, { useEffect, useState, type ReactNode } from "react";
import { repo, site } from "./content";
export const usageApp =
  "https://github.com/NexusFox88/nextjs-ai-usage-dashboard";
const action = "https://github.com/NexusFox88/flashboard-action";
const lessons = {
  "ai-usage": {
    title: "Count a retry once",
    part: "Model filter",
    note: "The filter selects requests after deduplication. Choose Swift and check the estimate against 2.3M input and 470k output tokens.",
    prompt:
      "Use the AI SDK completion callback in this Next.js project. Deliver the same request twice, then change its token count and replay it. Keep one accepted event, flag the conflict and verify the CSV. Use only the disposable fixture.",
    task: "Start with the Next.js example. Change the duplicate handler in lib/ledger.ts to accept a conflicting retry. Watch the assertion fail, restore the comparison and run it again.",
    command:
      "git clone " +
      usageApp +
      ".git\ncd nextjs-ai-usage-dashboard\nnpm ci --ignore-scripts\nnpx playwright install chromium\nnpm run verify",
    pass: "Both screen sizes show $255.22 and $127.61 in separate workspaces. The Next.js example uses a larger fixture than this component preview.",
    source: usageApp + "/blob/main/lib/ledger.ts",
    project: usageApp,
    download: usageApp + "/archive/refs/heads/main.zip",
    film: site + "usage.mp4",
    language: "Next.js, PostgreSQL and AI SDK",
  },
  "customer-portal": {
    title: "Switch customers during a query",
    part: "Account switcher",
    note: "Pause the response, then choose Ben. The old rows clear before the next response. This browser preview simulates the delay.",
    prompt:
      "Run the signed-in orders project with two local users. Pause a request, switch customers and check that old results never render. Revoke access, replay the previous read and check for HTTP 403. Do not log viewer URLs or tokens.",
    task: "Start the signed-in orders app. Verify the two accounts, then remove access and retry the original request. The downloadable app uses the pinned service version in its README.",
    command:
      "mkdir orders && cd orders\ncurl -fLO " +
      site +
      "embedded-orders.tar.gz\ntar xzf embedded-orders.tar.gz\nnpm ci && npm run setup\nnpx playwright install chromium\nnpm test\nnpm run stop",
    pass: "A session can read only its own rows. The browser test must reject a revoked grant even if its previous response is still available locally.",
    source: repo + "/blob/main/examples/embedded-orders/server.mjs",
    project: repo + "/tree/main/examples/embedded-orders",
    download: site + "embedded-orders.tar.gz",
    film: site + "revoke.mp4",
    language: "React, login and iframe access",
  },
  refund: {
    title: "Block a bad refund in a pull request",
    part: "Review controls",
    note: "Change the review stage to compare draft and published revenue. Both customers have an order numbered 1.",
    prompt:
      "Run the synthetic refund check with pending refunds deducted. Identify which two tenants and viewer roles disagree with the ledger. Change only the candidate to settled refunds. Run again and show the JUnit counts.",
    task: "Run both candidates locally. The pending command should exit with status 1. Compare the two commits on the example pull request to see the same check in GitHub Actions.",
    command:
      "git clone " +
      action +
      ".git\ncd flashboard-action\nINPUT_MODE=refund INPUT_CANDIDATE=pending node action.mjs\nINPUT_MODE=refund INPUT_CANDIDATE=net node action.mjs",
    pass: "Six mismatches on pending refunds. With net, all twelve viewer checks and one chart-impact check pass. Alpha returns to $1,130.",
    source: action + "/blob/main/refund/verify.mjs",
    project: action + "/pull/1",
    download: action + "/archive/refs/tags/v1.0.0.zip",
    film: site + "revenue-guard.mp4",
    language: "GitHub Actions and SQLite",
  },
};
type Lesson = keyof typeof lessons;
export function Workshop({
  id,
  children,
}: {
  id: Lesson;
  children: ReactNode;
}) {
  const item = lessons[id];
  const [show, toggle] = useState(false);
  const [active, activate] = useState(false);
  const [feedback, say] = useState("");
  useEffect(() => activate(true), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(item.prompt);
      say("Copied");
    } catch {
      say("Select the text above to copy");
    }
  }
  return (
    <div className="fb-lab" id="workshop" data-lesson={id} data-inspect={show}>
      <div className="lab-tools">
        <a href={item.project}>{item.language} ↗</a>
        {active && (
          <button
            type="button"
            aria-pressed={show}
            onClick={() => toggle(!show)}
          >
            {show ? "Hide highlight" : "Highlight component"}
          </button>
        )}
      </div>
      {show && (
        <div className="lab-hint" role="status">
          <b>{item.part}.</b> {item.note}{" "}
          <a
            href={
              id === "refund"
                ? item.source
                : repo +
                  "/blob/main/examples/components/" +
                  (id === "ai-usage"
                    ? "ai-usage-dashboard"
                    : "multi-tenant-dashboard") +
                  ".tsx"
            }
          >
            Source ↗
          </a>
        </div>
      )}
      {children}
      <details className="lab-drawer">
        <summary>Workshop · {item.title}</summary>
        <div className="lab-grid">
          <div>
            <h3>Run the test</h3>
            {id === "ai-usage" && (
              <p>
                <a href={usageApp + "#try-the-dashboard-on-github"}>
                  Run in GitHub Actions
                </a>{" "}
                to check both workspaces and download desktop and phone
                screenshots. The example uses sample data and needs no model
                key.
              </p>
            )}
            <p>
              To run locally, use Node 24 and Docker in an empty directory.{" "}
              {item.task}
            </p>
            <pre tabIndex={0}>
              <code>{item.command}</code>
            </pre>
            <p>
              <strong>Check your result.</strong> {item.pass}
            </p>
          </div>
          <div>
            <h3>Ask your agent</h3>
            <p>{item.prompt}</p>
            {active && (
              <button type="button" onClick={copy}>
                Copy task
              </button>
            )}{" "}
            <span role="status">{feedback}</span>
            <div className="lab-links">
              <a href={item.download}>Download project ↓</a>
              <a href={item.source}>Working code ↗</a>
              <a href={item.film}>Watch the walkthrough ↗</a>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
