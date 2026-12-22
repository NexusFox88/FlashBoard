import React from "react";

// Coordinates run from the outside edge towards the dashboard. Reflect the
// paths on the right, leaving each vendor's mark in its original orientation.
const leads = [
  {
    x: 174,
    y: 108,
    path: "M174 108H245Q257 108 266 117L372 223Q380 231 380 243V267Q380 280 389 289L473 373Q481 381 481 393V454",
  },
  {
    x: 264,
    y: 252,
    path: "M264 252H309Q322 252 331 261L439 369Q447 377 447 389V454",
  },
  {
    x: 100,
    y: 320,
    path: "M100 320H278Q290 320 299 329L337 367Q346 376 358 376H393Q413 376 413 396V454",
  },
];
function Wiring({ side }: { side: "agents" | "data" }) {
  const right = side === "data";
  const marks = right
    ? ["postgresql", "clickhouse", "duckdb"]
    : ["claude", "openai", "terminal"];
  return (
    <svg className={"wiring " + side} viewBox="0 0 510 440" aria-hidden="true">
      <g
        transform={right ? "translate(510 0) scale(-1 1)" : undefined}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      >
        <g className="fan">
          <path d="M-10 47H90Q100 47 108 55L153 100Q161 108 174 108 M-10 176H128Q139 176 147 184L207 244Q215 252 226 252H264 M-10 320H100" />
          <path d="M-10 68H81Q92 68 100 76L124 100Q132 108 144 108H174 M-10 198H112Q124 198 132 206L195 269Q203 277 214 277H264 M-10 368H34Q44 368 52 360L92 320" />
          <path d="M-10 240H64Q76 240 84 248L107 271 M-10 130H46Q56 130 64 122L77 109" />
          <circle cx="107" cy="271" r="3" fill="white" />
          <circle cx="77" cy="109" r="3" fill="white" />
        </g>
        {leads.map(({ path }, i) => (
          <g key={path}>
            <path d={path} />
            <path
              d={path}
              className="signal"
              pathLength={100}
              style={{ animationDelay: (right ? 0.24 : 0) + i * 0.38 + "s" }}
            />
          </g>
        ))}
      </g>
      {leads.map(({ x, y }, i) => (
        <g
          key={marks[i]}
          transform={`translate(${right ? 510 - x : x} ${y})`}
          className={"socket " + marks[i]}
        >
          <Socket name={marks[i]} />
        </g>
      ))}
    </svg>
  );
}

function Socket({ name }: { name: string }) {
  return (
    <>
      <rect
        x="-34"
        y="-34"
        width="68"
        height="68"
        rx="17"
        fill="#fff"
        stroke="#d6e2ef"
      />
      {name === "terminal" ? (
        <path
          d="M-15 -11L-3 0L-15 11M2 11H15"
          fill="none"
          stroke="#1751a0"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <image
          href={"./" + name + ".svg"}
          x="-17"
          y="-17"
          width="34"
          height="34"
        />
      )}
    </>
  );
}

export function Connections() {
  return (
    <div className="network" aria-hidden="true">
      <Wiring side="agents" />
      <Wiring side="data" />
      <svg viewBox="0 0 360 112" className="bridge">
        <g fill="none" stroke="#b4cef1" strokeWidth="1.3">
          <path d="M0 45H180V114" />
          <path d="M360 45H180" stroke="#abdcd9" />
        </g>
        {["claude", "openai", "favicon", "postgresql", "clickhouse"].map(
          (name, i) => (
            <g
              key={name}
              className={"socket " + name}
              transform={`translate(${40 + i * 70} 45) scale(${i === 2 ? 0.84 : 0.62})`}
            >
              <Socket name={name} />
            </g>
          ),
        )}
      </svg>
    </div>
  );
}
