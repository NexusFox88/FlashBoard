import type { createUsageTracker as baseTracker } from "@flash_board/usage";
import type { Telemetry, LanguageModelUsage, ProviderMetadata } from "ai";
type Base = ReturnType<typeof baseTracker>;
type Identity = { provider: string; model: string };
type Parts = "uncached" | "cacheRead" | "cacheWrite" | "text" | "reasoning";
export type TokenCounts = { input: number; output: number } & Record<
  Parts,
  number | null
>;
export type RateCard = { version: string } & Partial<Record<Parts, string>>;
export type Charge = { usd: string; source: string };
export interface Attribution {
  organizationId?: string;
  projectId?: string;
  actorId?: string;
  payer?: "personal" | "organization";
  payerId?: string;
}
export type StepCost = Identity &
  TokenCounts & {
    reportedUsd: string | null;
    estimateUsd: string | null;
    costUsd: string | null;
    chargeSource: string | null;
    basis: "reported" | "estimated" | "unknown";
    rateCard: ({ version: string } & Record<Parts, string | null>) | null;
  };
type Usage = Pick<LanguageModelUsage, "inputTokens" | "outputTokens"> &
  Partial<Pick<LanguageModelUsage, "inputTokenDetails" | "outputTokenDetails">>;
export function tokenBreakdown(usage: Usage): TokenCounts;
export function gatewayCharge(metadata?: ProviderMetadata): Charge | null;
export function measureStep(
  input: Identity & {
    usage: Usage;
    rateCard?: RateCard | null;
    charge?: Charge | null;
  },
): StepCost;
export interface CostRow {
  id: string;
  model: string;
  input: number;
  output: number;
  recordedAt: Date;
  detail: (StepCost & { attribution: Attribution }) | null;
}
export interface CostSummary {
  attribution: Attribution | null;
  provider: string | null;
  model: string;
  basis: StepCost["basis"];
  chargeSource: string | null;
  steps: string;
  input: string;
  output: string;
  costUsd: string | null;
}
export function createUsageTracker(
  options: Parameters<typeof baseTracker>[0],
): Base & {
  costRows(workspaceId: string): Promise<CostRow[]>;
  costSummary(
    workspaceId: string,
    options?: { includePersonal?: boolean },
  ): Promise<CostSummary[]>;
};
export interface UnrecordedStep {
  workspaceId: string;
  /** The original request ID suffixed with a colon and zero-based step number. */
  requestId: string;
  reason: "incomplete" | "write-unconfirmed";
}
export interface UsageTelemetryOptions {
  tracker: Pick<Base, "record">;
  workspaceId: string;
  requestId: string;
  attribution?: Attribution;
  pricing?: (identity: Identity) => RateCard | null | undefined;
  onUnrecorded: (gap: UnrecordedStep) => void | Promise<void>;
}
export interface UsageCallbackOptions extends UsageTelemetryOptions {
  tracker: ReturnType<typeof createUsageTracker>;
  readCharge?: (
    metadata: ProviderMetadata | undefined,
    identity: Identity,
  ) => Charge | null | undefined;
}
export function usageTelemetry(options: UsageTelemetryOptions): {
  recordInputs: false;
  recordOutputs: false;
  integrations: [Required<Pick<Telemetry, "onStepEnd" | "onStepError">>];
};

export function usageCallbacks(
  options: UsageCallbackOptions,
): Required<Pick<Telemetry, "onStepEnd" | "onStepError">>;
