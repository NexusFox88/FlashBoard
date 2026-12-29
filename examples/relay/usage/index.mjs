// Accept finalized server-side events only. Never persist a provider response.
function count(n) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw Error("Missing or invalid token count");
  return n;
}
function key(value) {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > 256 ||
    value !== value.trim() ||
    value.includes("\0")
  )
    throw Error("Expected a stable identifier");
  return value;
}
export function normalizeUsage(source, event) {
  if (!event || typeof event !== "object")
    throw Error("Expected a completed usage event");
  let input, output;
  switch (source) {
    case "ai-sdk": {
      const u = event.totalUsage ?? event.usage ?? event;
      input = u.inputTokens;
      output = u.outputTokens;
      break;
    }
    case "openai": {
      const u = event.usage ?? event;
      // Responses API and Chat Completions already include cached input and reasoning.
      input = u.input_tokens ?? u.prompt_tokens;
      output = u.output_tokens ?? u.completion_tokens;
      break;
    }
    case "anthropic": {
      const u = event.usage ?? event;
      input =
        count(u.input_tokens) +
        count(u.cache_creation_input_tokens ?? 0) +
        count(u.cache_read_input_tokens ?? 0);
      output = u.output_tokens;
      break;
    }
    case "litellm": {
      const u = event.usage ?? event;
      input = u.prompt_tokens;
      output = u.completion_tokens;
      break;
    }
    default:
      throw Error("Unsupported usage source");
  }
  count(count(input) + count(output));
  return { input, output };
}

export function createUsageTracker({ storage }) {
  if (typeof storage?.query !== "function")
    throw Error("Supply a PostgreSQL pool or client");
  async function init() {
    await storage.query(`CREATE TABLE IF NOT EXISTS flashboard_usage(
    workspace text NOT NULL, request_id text NOT NULL, model text NOT NULL,
    input_tokens bigint NOT NULL CHECK(input_tokens>=0),
    output_tokens bigint NOT NULL CHECK(output_tokens>=0),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(workspace,request_id))`);
  }
  async function record({
    workspaceId,
    requestId,
    model,
    source = "ai-sdk",
    usage,
  }) {
    if (model === "All") throw Error("All is reserved for the model filter");
    const { input, output } = normalizeUsage(source, usage);
    const values = [
      key(workspaceId),
      key(requestId),
      key(model),
      input,
      output,
    ];
    const inserted = await storage.query(
      `INSERT INTO flashboard_usage(workspace,request_id,model,input_tokens,output_tokens)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING request_id`,
      values,
    );
    if (!inserted.rowCount) {
      const prior = await storage.query(
        `SELECT 1 FROM flashboard_usage WHERE workspace=$1 AND request_id=$2
      AND model=$3 AND input_tokens=$4 AND output_tokens=$5`,
        values,
      );
      if (!prior.rowCount)
        throw Error("Conflicting usage for this workspace and request ID");
    }
    return { inserted: !!inserted.rowCount, input, output };
  }
  async function rows(workspaceId) {
    const { rows } = await storage.query(
      `SELECT request_id AS id,model,
    to_char(recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
    input_tokens::float8 AS input,output_tokens::float8 AS output
    FROM flashboard_usage WHERE workspace=$1 ORDER BY recorded_at,request_id`,
      [key(workspaceId)],
    );
    return rows;
  }
  return { init, record, rows };
}
