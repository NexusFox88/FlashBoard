import { ApiError, type FlashboardClient } from "@flashboard/client";

/** Read-only API reachability/authoring checks; no database or viewer certification. */
export async function diagnoseService(
  client: Pick<
    FlashboardClient,
    "health" | "listConnectors" | "listInputSchemas"
  >,
) {
  const checks: { stage: string; passed: true }[] = [];
  const steps = [
    { stage: "health", command: ["health"], run: () => client.health() },
    {
      stage: "connectors",
      command: ["connectors"],
      run: () => client.listConnectors(),
    },
    {
      stage: "schemas",
      command: ["schemas"],
      run: () => client.listInputSchemas(),
    },
  ];
  for (const step of steps) {
    try {
      await step.run();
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
