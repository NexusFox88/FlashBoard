export type EmbedNotification =
  | {
      kind: "dashboard";
      status: "loading" | "loaded" | "error";
      dashboardId: string;
    }
  | {
      kind: "calendar";
      status: "changed";
      activeCount: number;
      dashboardId: string;
    }
  | {
      kind: "chart";
      status: "loading" | "success" | "error";
      chartId: string;
      dashboardId: string;
      requestId: string;
      serverRequestId?: string;
    };
import type {
  ViewerState,
  ViewerBookmark,
  DateRangeSpec,
  ComparisonBaseline,
} from "@flash_board/schema";
export type { ViewerState, ViewerBookmark } from "@flash_board/schema";
export interface ReadyInfo {
  bookmarkFingerprint?: string;
  actions?: "openOrder"[];
  controls?: { field: string; label: string; type: "text" | "number" }[];
  capabilities: ("refresh" | "getState" | "setState" | "reset")[];
}
export interface DashboardController {
  ready(): Promise<ReadyInfo>;
  refresh(): Promise<void>;
  getBookmark(): Promise<ViewerBookmark>;
  getState(): Promise<ViewerState>;
  setState(patch: Partial<ViewerState> & { version: 1 }): Promise<void>;
  setFilters(filters: ViewerState["filters"]): Promise<void>;
  setDateRange(id: string, range: DateRangeSpec | null): Promise<void>;
  setComparison(
    id: string,
    range: DateRangeSpec,
    baseline: ComparisonBaseline,
  ): Promise<void>;
  reset(): Promise<void>;
  on(
    event: "action",
    listener: (action: import("@flash_board/schema").ViewerAction) => void,
  ): () => void;
  on(event: "stateChanged", listener: (state: ViewerState) => void): () => void;
  on(event: "ready", listener: (info: ReadyInfo) => void): () => void;
  on<K extends EmbedNotification["kind"]>(
    event: K,
    listener: (event: Extract<EmbedNotification, { kind: K }>) => void,
  ): () => void;
  navigate(sessionUrl: string, bookmark?: ViewerBookmark): void;
  clear(): void;
  stop(): void;
  destroy(): void;
}
export interface EmbedOptions {
  frame: HTMLIFrameElement;
  onEvent?: (event: EmbedNotification) => void;
}
export function createDashboard(
  options: EmbedOptions & {
    session: { url: string };
    bookmark?: ViewerBookmark;
  },
): DashboardController;
export function observeEmbed(
  options: EmbedOptions & { target?: Window },
): DashboardController;
