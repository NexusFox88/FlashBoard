import { ApiError, type createClient } from "@flash_board/client";
/** Registration commits before remote discovery. Preserve that fact on later failure. */
export async function connectSource(
  client: ReturnType<typeof createClient>,
  name: string,
  connectionString: string,
) {
  const connection = await client.createConnection({ name, connectionString });
  let stage: "test" | "catalog" = "test";
  try {
    await client.testConnection(connection.id);
    stage = "catalog";
    return { connection, catalog: await client.catalog(connection.id) };
  } catch (error) {
    const failure =
      error instanceof ApiError ? error.databaseFailure : undefined;
    throw new ApiError(
      error instanceof ApiError ? error.status : 0,
      "CONNECTION_SETUP_INCOMPLETE",
      "Connection was saved, but setup did not finish. Resume using the saved connection ID instead of creating another connection.",
      {
        connectionId: connection.id,
        saved: true,
        stage,
        cause: {
          code: error instanceof ApiError ? error.code : "CLI_ERROR",
          ...(failure ? { databaseFailure: failure } : {}),
        },
        resume: [
          ["connections", "test", connection.id],
          ["catalog", connection.id],
        ],
      },
    );
  }
}
