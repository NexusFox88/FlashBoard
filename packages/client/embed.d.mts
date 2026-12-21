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
export interface ReadyInfo {
  capabilities: "refresh"[];
}
export interface DashboardController {
  ready(): Promise<ReadyInfo>;
  refresh(): Promise<void>;
  on(event: "ready", listener: (info: ReadyInfo) => void): () => void;
  on<K extends EmbedNotification["kind"]>(
    event: K,
    listener: (event: Extract<EmbedNotification, { kind: K }>) => void,
  ): () => void;
  navigate(sessionUrl: string): void;
  clear(): void;
  stop(): void;
  destroy(): void;
}
export interface EmbedOptions {
  frame: HTMLIFrameElement;
  onEvent?: (event: EmbedNotification) => void;
}
export function createDashboard(
  options: EmbedOptions & { session: { url: string } },
): DashboardController;
export function observeEmbed(
  options: EmbedOptions & { target?: Window },
): DashboardController;
