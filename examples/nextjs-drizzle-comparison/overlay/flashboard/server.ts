import "server-only";
import { createDashboard } from "@flash_board/sdk";
import { db } from "../lib/db/drizzle";
import { model } from "./model";
import { authorize } from "../compare/access";
export const report = createDashboard<string>(model, {
  authorize,
  async execute({ text, values, signal }) {
    signal.throwIfAborted();
    // Only the SDK compiler supplies text. All viewer values remain bound parameters.
    const params = values.map((value) => {
      if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean" ||
        value === null
      )
        return value;
      throw new Error("Unsupported query parameter");
    });
    const query = db.$client.unsafe(text, params);
    const stop = () => query.cancel();
    signal.addEventListener("abort", stop, { once: true });
    try {
      return await query;
    } finally {
      signal.removeEventListener("abort", stop);
    }
  },
});
