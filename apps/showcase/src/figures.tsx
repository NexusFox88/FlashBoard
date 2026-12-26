import React from "react";

// Small line illustrations shared by the field guide index and article headers.
function Bars({ reverse = false }: { reverse?: boolean }) {
  return (
    <g fill={reverse ? "#188eac" : "#376cce"} stroke="none">
      {(reverse ? [13, 23, 8, 16, 28] : [9, 19, 14, 30, 23]).map(
        (height, j) => (
          <rect
            key={j}
            x={j * 8}
            y={32 - height}
            width="5"
            height={height}
            rx=".8"
          />
        ),
      )}
    </g>
  );
}
function Window({
  x,
  y,
  reverse = false,
}: {
  x: number;
  y: number;
  reverse?: boolean;
}) {
  return (
    <g transform={"translate(" + x + " " + y + ")"}>
      <rect width="60" height="57" rx="4" fill="#fff" />
      <path d="M0 11h60m-54-5.5h1m4 0h1m4 0h1" />
      <g transform="translate(12 15)">
        <Bars reverse={reverse} />
      </g>
    </g>
  );
}
export function Figure({ slug }: { slug: string }) {
  return (
    <svg
      className="figure"
      viewBox="0 0 190 116"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {slug === "testing-embedded-analytics" ? (
        <>
          <rect x="20" y="22" width="126" height="75" rx="7" fill="white" />
          <path d="M20 42h126M35 58h35m-35 20h35m19-20h36m-36 20h18" />
          <circle cx="143" cy="76" r="23" fill="#e4f6f3" stroke="#118679" />
          <path d="m133 76 7 7 14-15" stroke="#118679" strokeWidth="3" />
        </>
      ) : slug === "embedded-analytics-observability" ? (
        <>
          <path d="M28 38h134M28 77h134" strokeDasharray="4 5" />
          <path d="M28 38h43q14 0 14 14v11q0 14 14 14h63" strokeWidth="2" />
          {[
            [28, 38],
            [85, 58],
            [162, 77],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="10" fill="white" />
          ))}
          <circle cx="162" cy="77" r="5" stroke="none" fill="#118679" />
        </>
      ) : slug === "supabase-embedded-analytics" ? (
        <>
          <ellipse cx="51" cy="33" rx="27" ry="8" fill="white" />
          <path d="M24 33v47a27 8 0 0 0 54 0V33M24 57a27 8 0 0 0 54 0M78 56h36" />
          <path fill="#e4f6f3" d="M136 25l26 9v22q0 21-26 34-26-13-26-34V34z" />
          <path strokeWidth="3" stroke="#118679" d="M124 55l8 9 16-19" />
        </>
      ) : slug === "recharts-embedded-dashboard" ? (
        <>
          <path d="M24 89h142" />
          {[34, 51, 27, 59, 48, 69].map((h, i) => (
            <g key={i} stroke="none">
              <rect
                x={27 + i * 24}
                y={89 - h}
                width="8"
                height={h}
                fill="#2461ca"
              />
              <rect
                x={37 + i * 24}
                y={89 - h * 0.6}
                width="8"
                height={h * 0.6}
                fill="#2bb1a5"
              />
            </g>
          ))}
        </>
      ) : slug === "shadcn-dashboard-template" ? (
        <>
          <rect x="22" y="24" width="146" height="69" rx="6" fill="white" />
          <path d="M22 42h146M99 42v51M111 55h44m-44 11h44m-44 11h44" />
          <g transform="translate(40 48)">
            <Bars />
          </g>
          <rect x="34" y="31" width="17" height="4" fill="#335aa0" />
        </>
      ) : slug === "open-source-embedded-analytics" ? (
        <>
          {[22, 75, 128].map((x, i) => (
            <g key={x} transform={"translate(" + x + " 28)"}>
              <rect
                width="42"
                height="61"
                rx="4"
                fill={i === 1 ? "#e7f2ff" : "white"}
              />
              <path d="M9 14h24M9 24h17M9 34h24" />
              <path stroke="#118679" strokeWidth="2" d="M12 46l6 6 12-11" />
            </g>
          ))}
        </>
      ) : slug === "nextjs-postgres-embedded-analytics" ? (
        <>
          <ellipse cx="39" cy="34" rx="22" ry="8" fill="white" />
          <path d="M17 34v42a22 8 0 0 0 44 0V34M17 55a22 8 0 0 0 44 0M61 56h54l-6-6m6 6-6 6" />
          <Window x={116} y={28} />
        </>
      ) : slug === "headless-embedded-analytics" ? (
        <>
          <Window x={14} y={26} reverse />
          <path d="M80 54h27m-6-6 6 6-6 6M80 64l6-6m-6 6 6 6m-6-6h27" />
          <rect x={114} y={26} width={60} height={57} rx="4" fill="white" />
          <path
            d="M114 41h60m-50 12h15m12 0h11m-38 15h15m12 0h11"
            stroke="#1864d7"
          />
        </>
      ) : slug === "embedded-analytics-mcp" ? (
        <>
          <rect x={13} y={25} width={62} height={65} rx={6} fill="white" />
          <path d="M13 40H75M21 32h1m5 0h1m5 0h1M25 54l9 8-9 8m15 0h14M75 58h42" />
          <circle cx="95" cy="58" r="5" fill="#00847d" stroke="white" />
          <Window x={117} y={30} reverse />
        </>
      ) : slug === "build-vs-embed" ? (
        <>
          <Window x={9} y={15} />
          <Window x={120} y={45} reverse />
          <path d="M30 82h52l-6 -6m6 6 -6 6M157 30H105l6 6m-6 -6 6 -6" />
          <path stroke="#00847d" d="M84 96l24 -78" />
        </>
      ) : slug === "multi-tenant-analytics" ? (
        <>
          <Window x={17} y={30} />
          <Window x={113} y={30} reverse />
          <path d="M95 11v94" strokeDasharray="1 5" />
          <circle cx="95" cy="58" r="14" fill="#e2f1ff" />
          <rect x="89" y="57" width="12" height="9" rx="2" />
          <path d="M91 57v-3a4 4 0 0 1 8 0v3" />
        </>
      ) : slug === "react-embedded-analytics" ? (
        <>
          <rect x="17" y="14" width="121" height="87" rx="5" fill="white" />
          <path d="M17 29h121M24 22h1m5 0h1m5 0h1M54 29v72" />
          <path
            stroke="#aac3ed"
            strokeWidth="3"
            d="M26 42h17M26 52h11M26 62h15M26 72h12"
          />
          <rect
            x="66"
            y="41"
            width="60"
            height="47"
            rx="3"
            strokeDasharray="3 4"
            fill="#edf5ff"
          />
          <Window x={114} y={36} reverse />
          <path d="M106 64H83m6-6-6 6 6 6" />
        </>
      ) : (
        <>
          <path d="M22 81h146M45 81c23 0 3-51 33-51h35c29 0 10 51 32 51" />
          {[22, 45, 95, 145, 168].map((x) => (
            <circle key={x} cx={x} cy="81" r="5" fill="white" />
          ))}
          <circle cx="75" cy="30" r="5" fill="#4678cf" />
          <circle cx="113" cy="30" r="13" fill="#d5f6f4" />
          <path d="m107 30 4 4 8-9" stroke="#00847d" strokeWidth="2" />
          <path strokeDasharray="2 4" d="M113 48v19" />
        </>
      )}
    </svg>
  );
}
