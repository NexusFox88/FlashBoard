import type { createUsageTracker } from "@flash_board/usage";
import type { Telemetry } from "ai";
export { createUsageTracker } from "@flash_board/usage";

export interface UnrecordedStep {
  workspaceId: string;
  /** The original request ID suffixed with a colon and zero-based step number. */
  requestId: string;
  reason: "incomplete" | "write-unconfirmed";
}
export interface UsageTelemetryOptions {
  tracker: Pick<ReturnType<typeof createUsageTracker>, "record">;
  workspaceId: string;
  requestId: string;
  onUnrecorded: (gap: UnrecordedStep) => void | Promise<void>;
}
export function usageTelemetry(options: UsageTelemetryOptions): {
  recordInputs: false;
  recordOutputs: false;
  integrations: [Required<Pick<Telemetry, "onStepEnd" | "onStepError">>];
};
