import {
  measureStep,
  gatewayCharge,
  attribution as dimensions,
} from "./cost.mjs";
import { writeStep } from "./ledger.mjs";
export { createUsageTracker } from "./ledger.mjs";
export { measureStep, gatewayCharge, tokenBreakdown } from "./cost.mjs";

// Create once per server-authorized generation. A tool loop can have many steps.
function callbacks({
  tracker,
  workspaceId,
  requestId,
  onUnrecorded,
  attribution,
  pricing,
  readCharge = gatewayCharge,
}) {
  if (
    typeof tracker?.record !== "function" ||
    typeof onUnrecorded !== "function"
  )
    throw Error("Provide a usage tracker and a reconciliation handler");
  if (
    ![workspaceId, requestId].every(
      (key) =>
        typeof key === "string" &&
        key.length > 0 &&
        key.trim() === key &&
        !key.includes("\0") &&
        key.length <= 256,
    ) ||
    requestId.length > 239
  )
    throw Error("Provide stable workspace and request identifiers");
  const labels = dimensions(attribution);
  if (
    (pricing && typeof pricing !== "function") ||
    typeof readCharge !== "function"
  )
    throw Error("Expected pricing and charge resolvers");
  if (
    !tracker[writeStep] &&
    (attribution ||
      pricing ||
      (readCharge !== gatewayCharge && readCharge !== noCharge))
  )
    throw Error("Use the AI SDK tracker for attributed costs");
  function stepKey(stepNumber) {
    if (!Number.isSafeInteger(stepNumber) || stepNumber < 0)
      throw Error("Expected an AI SDK step number");
    return { workspaceId, requestId: requestId + ":" + stepNumber };
  }

  return {
    async onStepError({ stepNumber }) {
      await onUnrecorded({ ...stepKey(stepNumber), reason: "incomplete" });
    },
    async onStepEnd({
      stepNumber,
      model,
      usage,
      finishReason,
      providerMetadata,
    }) {
      const key = stepKey(stepNumber);
      if (
        finishReason === "error" ||
        finishReason === "unknown" ||
        usage?.inputTokens == null ||
        usage?.outputTokens == null
      ) {
        await onUnrecorded({ ...key, reason: "incomplete" });
        return;
      }
      try {
        if (tracker[writeStep]) {
          const identity = {
            provider: model.provider,
            model: model.modelId,
          };
          const charge = readCharge(providerMetadata, identity);
          const detail = measureStep({
            ...identity,
            usage,
            rateCard: pricing?.(identity),
            charge,
          });
          await tracker[writeStep]({
            ...key,
            detail: { ...detail, attribution: labels },
          });
          return;
        }
        await tracker.record({
          ...key,
          model: model.modelId,
          source: "ai-sdk",
          usage: {
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
          },
        });
      } catch {
        // The database may have committed before the caller lost its connection.
        await onUnrecorded({ ...key, reason: "write-unconfirmed" });
      }
    },
  };
}

// Privacy-filtered SDK telemetry removes providerMetadata. Never let a
// manually replayed, unfiltered step change an estimate into a charge.
export function usageTelemetry(options) {
  if (options.readCharge)
    throw Error("Use usageCallbacks to read reported charges");
  return {
    recordInputs: false,
    recordOutputs: false,
    integrations: [callbacks({ ...options, readCharge: noCharge })],
  };
}
function noCharge() {
  return null;
}

// Direct lifecycle hooks see provider metadata before the telemetry privacy filter.
export function usageCallbacks(options) {
  if (!options.tracker?.[writeStep])
    throw Error("Use the AI SDK tracker for attributed costs");
  return callbacks(options);
}
