import "./sdk.css";
import "./query-demo.css";
import "./sandbox.css";
import "./open-metrics.css";
import "./library.css";
import { RevenueGuide } from "./revenue";
import { StudioGuide } from "./studio-guide";
import { PortalGuide } from "./portal-guide";
import { McpGuide } from "./mcp-guide";
import { Review } from "./metric-review";
import React from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import "@flash_board/react/styles.css";
import "./style.css";
import "./directory.css";
import "./studio.css";
import type { Mode } from "./catalog";
import "../../../examples/starters/report.css";
import { Showcase } from "./showcase";
const root = document.getElementById("root")!;
const sample = document.getElementById("order-sample");
const review = document.getElementById("metric-review");
const portal = root.querySelector<HTMLElement>(".portal-guide");
const revenue = root.querySelector<HTMLElement>("[data-revenue]");
const studio = root.querySelector<HTMLElement>("[data-studio]");
const library =
  root.querySelector<HTMLElement>("[data-library]")?.dataset.library;
const starter =
  root.querySelector<HTMLElement>("[data-starter]")?.dataset.starter;
const bench = root.querySelector<HTMLElement>("[data-workbench]")?.dataset
  .workbench as Mode | undefined;
const metrics = root.querySelector<HTMLElement>("[data-open-metrics]")?.dataset
  .openMetrics;
const sdk = root.querySelector<HTMLElement>("[data-sdk]")?.dataset.sdk;
if (sdk)
  void import("./sdk").then(({ SdkPage }) =>
    hydrateRoot(
      root,
      <SdkPage
        zh={sdk === "zh"}
        section={Number(
          root.querySelector<HTMLElement>("[data-sdk]")?.dataset.section || 0,
        )}
      />,
    ),
  );
else if (metrics)
  void import("./open-metrics").then(({ OpenMetrics }) =>
    hydrateRoot(root, <OpenMetrics data={JSON.parse(metrics)} />),
  );
else if (bench)
  void import("./studio").then(({ Studio }) =>
    hydrateRoot(root, <Studio mode={bench} />),
  );
else if (starter)
  void import("./starters").then(({ Starter }) =>
    hydrateRoot(root, <Starter slug={starter} />),
  );
else if (library) {
  const files = Array.from(
    root.querySelectorAll<HTMLElement>("[data-source]"),
    (e) => ({ path: e.dataset.source!, content: e.textContent ?? "" }),
  );
  void import("./library").then(({ Library }) =>
    hydrateRoot(
      root,
      <Library id={library === "all" ? undefined : library} files={files} />,
    ),
  );
} else if (revenue)
  hydrateRoot(root, <RevenueGuide ops={revenue.dataset.revenue === "true"} />);
else if (studio)
  hydrateRoot(root, <StudioGuide slug={studio.dataset.studio!} />);
else if (portal)
  hydrateRoot(root, <PortalGuide custom={portal.dataset.custom === "true"} />);
else if (root.querySelector(".mcp-guide")) hydrateRoot(root, <McpGuide />);
else if (review) hydrateRoot(review, <Review />);
else if (sample) {
  void import("./order-sample").then(({ OrderSample }) =>
    hydrateRoot(
      sample,
      <OrderSample single={sample.dataset.mode === "chart"} />,
    ),
  );
} else if (
  location.pathname.endsWith("/sample.html") ||
  new URLSearchParams(location.search).get("embed") === "1"
) {
  void import("./sample-view").then(({ Sample }) =>
    createRoot(root).render(<Sample />),
  );
} else if (root.firstElementChild) hydrateRoot(root, <Showcase />);
else createRoot(root).render(<Showcase />);
