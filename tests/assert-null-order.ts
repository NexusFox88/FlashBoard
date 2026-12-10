import assert from "node:assert/strict";
import type { createClient } from "@flash_board/client";

/** Real-engine contract: null placement must not depend on direction or dialect. */
export async function assertNullOrdering(
  client: ReturnType<typeof createClient>,
  datasetId: string,
) {
  for (const direction of ["asc", "desc"] as const) {
    for (const nulls of ["first", "last"] as const) {
      const query = {
        datasetId,
        dimensions: ["occurred_at"],
        // Deliberately reuse a source-column name for a different aggregate output.
        metrics: [{ field: "occurred_at", op: "min" as const, as: "amount" }],
        orderBy: [{ field: "amount", direction, nulls }],
      };
      const result = await client.query(query);
      assert.ok(result.rows.length >= 2);
      assert.equal(
        result.rows[nulls === "first" ? 0 : result.rows.length - 1].amount,
        null,
      );
      const values = result.rows
        .filter((r) => r.amount !== null)
        .map((r) => String(r.amount));
      const expected = [...values].sort();
      if (direction === "desc") expected.reverse();
      assert.deepEqual(values, expected);
      const limited = await client.query({ ...query, limit: 1 });
      assert.equal(limited.rows[0].amount, result.rows[0].amount);
      assert.equal(limited.truncated, true);
      const bucketed = await client.query({
        datasetId,
        timeDimensions: [
          { field: "occurred_at", grain: "month", as: "occurred_at" },
        ],
        metrics: [{ field: "amount", op: "sum", as: "total" }],
        orderBy: [{ field: "occurred_at", direction, nulls }],
      });
      assert.equal(
        bucketed.rows[nulls === "first" ? 0 : bucketed.rows.length - 1]
          .occurred_at,
        null,
      );
    }
  }
}
