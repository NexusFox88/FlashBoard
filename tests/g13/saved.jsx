import { useMemo } from "react";
import { createViewerClient } from "@flash_board/client/viewer";
import { Chart } from "@flash_board/react/chart";
export function Saved({ grant, filters }) {
  const client = useMemo(() => createViewerClient(grant), [grant]);
  return (
    <Chart
      title="Country"
      type="bar"
      x="country"
      y="revenue"
      client={client}
      dashboardId={grant.dashboardId}
      chartId="markets"
      filters={filters}
    />
  );
}
