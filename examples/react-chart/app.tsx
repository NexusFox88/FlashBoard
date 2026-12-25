import { useCallback, useState } from "react";
import {
  Chart,
  useFilters,
  type ViewerController,
  type ConnectViewer,
} from "@flash_board/react";
import "@flash_board/react/styles.css";

// The server issues a viewer token for this dashboard, with the app's exact
// origin and read-back access to "market". Use the host login as the React key.
export function SalesTrend({
  baseUrl,
  dashboardId,
  token,
}: {
  baseUrl: string;
  dashboardId: string;
  token: string;
}) {
  const [viewer, setViewer] = useState<ViewerController>();
  const connectViewer = useCallback<ConnectViewer>((_, controller) => {
    setViewer(controller);
    return () => setViewer(undefined);
  }, []);
  const { filters, setFilters } = useFilters(viewer);
  return (
    <section>
      {filters && Object.hasOwn(filters, "market") && (
        <button
          type="button"
          aria-pressed={filters.market === "US"}
          onClick={() =>
            setFilters({ market: filters.market === "US" ? null : "US" })
          }
        >
          US orders
        </button>
      )}
      <Chart
        {...{ baseUrl, dashboardId, token, connectViewer }}
        chartId="markets"
        theme={{
          mode: "dark",
          font: "system",
          radius: 12,
          spacing: 16,
          palette: ["#88caff", "#58d9c9"],
        }}
      />
    </section>
  );
}
