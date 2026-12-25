import { ApiError, type FlashboardClient } from "@flash_board/client";
import { inputSchemaNameSchema } from "@flash_board/schema";
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.every((item) => typeof item === "string" && item.length > 0);

/** Read-only API reachability/authoring checks; no database or viewer certification. */
export async function diagnoseService(
  client: Pick<
    FlashboardClient,
    "health" | "listConnectors" | "listInputSchemas"
  >,
) {
  const checks: { stage: string; passed: true }[] = [];
  const steps = [
    {
      stage: "health",
      command: ["health"],
      run: () => client.health(),
      valid: (value: unknown) => record(value) && value.status === "ok",
    },
    {
      stage: "connectors",
      command: ["connectors"],
      run: () => client.listConnectors(),
      valid: (value: unknown) =>
        Array.isArray(value) &&
        value.every(
          (item) =>
            record(item) &&
            typeof item.id === "string" &&
            item.id.length > 0 &&
            strings(item.schemes),
        ),
    },
    {
      stage: "schemas",
      command: ["schemas"],
      run: () => client.listInputSchemas(),
      valid: (value: unknown) =>
        record(value) &&
        strings(value.names) &&
        inputSchemaNameSchema.options.every((name) =>
          (value.names as string[]).includes(name),
        ),
    },
  ];
  for (const step of steps) {
    try {
      if (!step.valid(await step.run()))
        throw new ApiError(
          0,
          "INVALID_RESPONSE",
          "The service returned an unexpected diagnostic response.",
        );
      checks.push({ stage: step.stage, passed: true });
    } catch (error) {
      throw new ApiError(
        error instanceof ApiError ? error.status : 0,
        "DIAGNOSTIC_FAILED",
        "A read-only service check failed. Inspect the stage and cause, repair configuration, then retry the indicated command.",
        {
          stage: step.stage,
          checks,
          cause: {
            code: error instanceof ApiError ? error.code : "CLIENT_ERROR",
          },
          retry: step.command,
          writesPerformed: false,
        },
      );
    }
  }
  return { ok: true, checks, writesPerformed: false, databaseExecuted: false };
}
