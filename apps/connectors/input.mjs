import { z } from "zod";
import {
  datasetRecordSchema,
  filterSchema,
  querySchema,
} from "@flash_board/schema";

export const executeInput = z
  .object({
    query: querySchema.refine(
      (query) => query.parameters === undefined,
      "SQL parameters require the SQL execution path",
    ),
    dataset: datasetRecordSchema.refine(
      (dataset) => !dataset.sql,
      "SQL datasets require the SQL execution path",
    ),
    authorizationFilters: z.array(filterSchema).max(1000),
  })
  .strict()
  .refine((value) => value.query.datasetId === value.dataset.id, {
    message: "Dataset mismatch",
  });
