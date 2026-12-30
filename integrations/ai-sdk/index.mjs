export { createUsageTracker } from "@flash_board/usage";

// Create once per server-authorized generation. A tool loop can have many steps.
export function usageTelemetry({
  tracker,
  workspaceId,
  requestId,
  onUnrecorded,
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
  function stepKey(stepNumber) {
    if (!Number.isSafeInteger(stepNumber) || stepNumber < 0)
      throw Error("Expected an AI SDK step number");
    return { workspaceId, requestId: requestId + ":" + stepNumber };
  }

  return {
    recordInputs: false,
    recordOutputs: false,
    integrations: [
      {
        async onStepError({ stepNumber }) {
          await onUnrecorded({ ...stepKey(stepNumber), reason: "incomplete" });
        },
        async onStepEnd({ stepNumber, model, usage, finishReason }) {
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
      },
    ],
  };
}
