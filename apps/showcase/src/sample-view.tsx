import React from "react";
import { DashboardView } from "@flash_board/react";
import { dashboard, clientForRange, identifiers, ranges } from "./sample";
export function Sample() {
  const params = new URLSearchParams(location.search);
  const country = params.get("country");
  const range = Number(params.get("range"));
  const index = range === 1 || range === 2 ? range : 0;
  const client = clientForRange(index);
  const view = {
    ...dashboard,
    description: ranges[index] + " · Sample orders · USD",
  };
  const start =
    country && identifiers.includes(country)
      ? { values: { country }, dates: {} }
      : undefined;
  return (
    <main className="sample-frame">
      <DashboardView
        dashboard={view}
        client={client}
        start={start}
        onFilterChange={(filters) => {
          if (window.parent === window) return;
          const country = filters[0]?.value ?? "";
          if (country === "" || identifiers.includes(String(country)))
            window.parent.postMessage(
              { type: "sample-market", country },
              location.origin,
            );
        }}
      />
      <p className="sample-foot">
        Public sample data processed locally in the FlashBoard renderer. Try US,
        UK, DE or JP.
      </p>
    </main>
  );
}
