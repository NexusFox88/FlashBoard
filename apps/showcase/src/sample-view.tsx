import React from "react";
import { DashboardView } from "@flash_board/react";
import { dashboard, sampleClient } from "./sample";
export function Sample() {
  return (
    <main className="sample-frame">
      <p className="sample-label">
        <span /> INTERACTIVE SAMPLE <span className="sample-separator">/</span>{" "}
        Browser data · no account or connection needed
      </p>
      <DashboardView dashboard={dashboard} client={sampleClient} />
      <p className="sample-foot">
        Real FlashBoard renderer. Sample data calculated in this browser. No
        live database, agent or authentication service is connected.
      </p>
    </main>
  );
}
