import React, { useEffect, useRef, useState } from "react";

const chapters = [
  [0, "Ask Codex"],
  [5, "Connect PostgreSQL"],
  [11, "Verify totals and save four charts"],
  [17, "Embed the iframe"],
  [22, "Filter US orders and export CSV"],
] as const;

export function Walkthrough() {
  const player = useRef<HTMLVideoElement>(null);
  const [interactive, setInteractive] = useState(false);
  const [started, setStarted] = useState(false);
  useEffect(() => setInteractive(true), []);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState(false);

  function seek(time: number) {
    const video = player.current!;
    setStarted(true);
    video.scrollIntoView({ block: "nearest" });
    video.currentTime = time;
    void video.play().catch((reason) => {
      if (reason.name === "NotSupportedError") setError(true);
    });
  }

  return (
    <section
      id="codex"
      className="split walkthrough"
      aria-labelledby="film-title"
    >
      <div>
        <span className="eyebrow">Codex CLI · 40 seconds</span>
        <h2 id="film-title">From Postgres to your app</h2>
        <ol aria-label="Video chapters">
          {chapters.map(([time, title], index) => (
            <li key={time}>
              <button
                type="button"
                disabled={!interactive || error}
                aria-current={active === index ? "step" : undefined}
                onClick={() => seek(time)}
              >
                <time dateTime={`PT${time}S`}>
                  0:{String(time).padStart(2, "0")}
                </time>
                {title}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <div className="film-player">
          <video
            ref={player}
            aria-labelledby="film-title"
            controls={!interactive || started}
            onPlay={() => setStarted(true)}
            playsInline
            preload="none"
            width="1600"
            height="900"
            poster="./codex.jpg"
            onTimeUpdate={(e) => {
              const video = e.currentTarget;
              if (!video.ended)
                setActive(
                  chapters.filter(([t]) => t <= video.currentTime).length - 1,
                );
            }}
            onEnded={() => setActive(-1)}
            onError={(event) => {
              if (event.target === event.currentTarget) setError(true);
            }}
          >
            <source src="./codex.mp4" type='video/mp4; codecs="avc1.640028"' />
            <source
              src="./codex.webm"
              type='video/webm; codecs="vp9"'
              onError={() => setError(true)}
            />
            <track
              kind="captions"
              label="English"
              src="./codex.vtt"
              srcLang="en"
            />
          </video>
          {interactive && !started && !error && (
            <button
              type="button"
              aria-label="Play Codex walkthrough"
              onClick={() => seek(0)}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 64 64"
                width="64"
                height="64"
              >
                <circle
                  cx="32"
                  cy="32"
                  r="31"
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="2"
                />
                <path d="M26 20 45 32 26 44Z" fill="white" />
              </svg>
            </button>
          )}
        </div>
        {error && (
          <p role="status">Video unavailable. Read the walkthrough below.</p>
        )}
        <details>
          <summary>How this run worked</summary>
          <p>
            This silent replay pairs an edited Codex CLI run with browser
            captures of the resulting app. It uses synthetic orders in
            PostgreSQL and FlashBoard 0.4.0. <code>./fb</code> is a local
            shortcut for the Skill runner.
          </p>
          <p>
            Codex inspected the orders table through a read-only connection. It
            checked Acme’s $280,200 across 2,310 orders and saved revenue, order
            count, monthly trend and country charts.
          </p>
          <p>
            Northwind’s local backend issues an Acme-only session. The iframe
            opens the returned URL and renews the session. In the browser,
            filtering to US shows 804 orders and $105,900. The exported country
            CSV confirms the same revenue.
          </p>
        </details>
      </div>
    </section>
  );
}
