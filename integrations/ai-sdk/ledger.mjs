import { createUsageTracker as baseTracker } from "@flash_board/usage";
import { identifier } from "./cost.mjs";

export const writeStep = Symbol("record usage step");

export function createUsageTracker({ storage }) {
  const base = baseTracker({ storage });
  async function init() {
    await base.init();
    await storage.query(
      "ALTER TABLE flashboard_usage ADD COLUMN IF NOT EXISTS sdk_detail jsonb",
    );
  }
  async function recordStep({ workspaceId, requestId, detail }) {
    const values = [
      identifier(workspaceId),
      identifier(requestId),
      detail.model,
      detail.input,
      detail.output,
      JSON.stringify(detail),
    ];
    const result = await storage.query(
      `INSERT INTO flashboard_usage(workspace,request_id,model,input_tokens,output_tokens,sdk_detail)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT(workspace,request_id) DO NOTHING`,
      values,
    );
    if (!result.rowCount) {
      const existing = await storage.query(
        `SELECT 1 FROM flashboard_usage WHERE workspace=$1 AND request_id=$2
         AND model=$3 AND input_tokens=$4 AND output_tokens=$5 AND sdk_detail=$6::jsonb`,
        values,
      );
      if (!existing.rowCount) throw Error("Conflicting step details");
    }
  }
  async function costRows(workspaceId) {
    const result = await storage.query(
      `SELECT request_id AS id, model, input_tokens::float8 AS input, output_tokens::float8 AS output,
       recorded_at AS "recordedAt", sdk_detail AS detail FROM flashboard_usage
       WHERE workspace=$1 ORDER BY recorded_at,request_id`,
      [identifier(workspaceId)],
    );
    return result.rows;
  }
  // Keep estimates, actuals, and unknowns separate even when reporting across models.
  async function costSummary(workspaceId, { includePersonal = true } = {}) {
    if (typeof includePersonal !== "boolean")
      throw Error("Expected a payer filter");
    const result = await storage.query(
      `SELECT sdk_detail->'attribution' AS attribution, sdk_detail->>'provider' AS provider, model,
        COALESCE(sdk_detail->>'basis','unknown') AS basis, sdk_detail->>'chargeSource' AS "chargeSource",
        count(*)::text AS steps, sum(input_tokens)::text AS input, sum(output_tokens)::text AS output,
        sum((sdk_detail->>'costUsd')::numeric)::text AS "costUsd"
       FROM flashboard_usage WHERE workspace=$1
       AND ($2::boolean OR sdk_detail->'attribution'->>'payer' = 'organization')
       GROUP BY 1,2,3,4,5 ORDER BY 1,2,3,4,5`,
      [identifier(workspaceId), includePersonal],
    );
    return result.rows;
  }
  return { ...base, init, [writeStep]: recordStep, costRows, costSummary };
}
