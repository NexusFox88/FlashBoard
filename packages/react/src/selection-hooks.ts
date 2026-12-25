import { useLayoutEffect, useState } from "react";
import type { ChartDrill, ViewerState } from "@flash_board/schema";
import type { ViewerController } from "./index.js";

// A controller belongs to a single viewer scope. Hide the previous snapshot on
// a controller change, including the render before the new subscription starts.
function useSelection(controller?: ViewerController) {
  const [current, setCurrent] = useState<{
    owner: ViewerController;
    state: ViewerState;
  }>();
  useLayoutEffect(() => {
    if (!controller) {
      setCurrent(undefined);
      return;
    }
    const receive = (state: ViewerState) =>
      setCurrent({ owner: controller, state });
    const unsubscribe = controller.subscribe(receive);
    receive(controller.getState());
    return unsubscribe;
  }, [controller]);
  return current && current.owner === controller ? current.state : undefined;
}
export function useFilters(controller?: ViewerController) {
  const filters = useSelection(controller)?.filters;
  return {
    filters,
    setFilters: (patch: ViewerState["filters"]) =>
      controller?.setState({ version: 1, filters: patch }),
  };
}
export function useComparison(
  controller: ViewerController | undefined,
  id: string,
) {
  const dates = useSelection(controller)?.dates;
  const value = dates && Object.hasOwn(dates, id) ? dates[id] : undefined;
  return {
    comparison: value?.kind === "comparison" ? value : undefined,
    setComparison: (
      selection: Extract<
        NonNullable<ViewerState["dates"][string]>,
        { kind: "comparison" }
      >,
    ) => controller?.setState({ version: 1, dates: { [id]: selection } }),
  };
}
export function useDrilldown(
  controller: ViewerController | undefined,
  chartId: string,
) {
  const drills = useSelection(controller)?.drills;
  return {
    drill:
      drills && Object.hasOwn(drills, chartId) ? drills[chartId] : undefined,
    setDrill: (drill: ChartDrill | null) =>
      controller?.setState({ version: 1, drills: { [chartId]: drill } }),
  };
}
