import React, { useEffect, useState } from "react";
import { docs, pages } from "./content";

const stages = [
  ["Live", "$4,000", "Both dashboards sum gross sales."],
  [
    "Draft",
    "$3,700",
    "The private preview deducts refunds. Live stays at $4,000.",
  ],
  [
    "Published",
    "$3,700",
    "New Acme sessions show net revenue on both dashboards.",
  ],
  [
    "Rollback",
    "$4,000",
    "The old definition is back. The two refunds are still in the database.",
  ],
] as const;

export function ReviewFilm({ base }: { base: string }) {
  const src = base + "metric-review";
  return (
    <figure className="case-film">
      <video
        controls
        playsInline
        preload="none"
        poster={src + ".jpg"}
        width="1600"
        height="900"
        aria-label="Review a Codex metric change in 30 seconds"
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
      <figcaption>
        30 seconds · Codex patch, CLI results and browser captures
      </figcaption>
    </figure>
  );
}

export function Review() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [index, setIndex] = useState(1);
  const [stage, amount, note] = stages[index];
  return (
    <div className="replay">
      <div className="patch">
        <code>semanticView.orders.json</code>
        <code>−　"field": "gross"</code>
        <code>+　"field": "net"</code>
      </div>
      <div className="replay-body">
        <div role="group" aria-label="Replay a review stage">
          {stages.map(([name], i) => (
            <button
              key={name}
              type="button"
              disabled={!ready}
              aria-pressed={index === i}
              onClick={() => setIndex(i)}
            >
              {name}
            </button>
          ))}
        </div>
        <div aria-live="polite" aria-atomic="true">
          <div className="replay-values">
            {["Executive", "Customer"].map((title) => (
              <div key={title}>
                {title}
                <strong>{amount}</strong>
              </div>
            ))}
          </div>
          <div className="replay-note">
            <b>{stage}</b> · {note}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReviewStory() {
  return (
    <section id="review" className="split">
      <div>
        <span className="eyebrow">Analytics as code</span>
        <h2>What changes when you subtract refunds?</h2>
        <p>
          Codex edited one line. Two dashboards use it. Replay the review with
          Acme’s four sample orders. Then{" "}
          <a
            href={
              docs + "releases#require-independent-verification-on-the-server"
            }
          >
            require an independent check
          </a>{" "}
          before publishing.
        </p>
        <a className="text-link" href={"./" + pages[2].slug + "/"}>
          Run the example →
        </a>
        <details>
          <summary>Watch the review · 30s</summary>
          <ReviewFilm base="./" />
        </details>
      </div>
      <Review />
    </section>
  );
}
