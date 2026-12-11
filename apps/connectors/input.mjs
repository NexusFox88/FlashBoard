import { z } from "zod";
import {
  datasetRecordSchema,
  filterSchema,
  querySchema,
} from "@flash_board/schema";

export const executeInput = z
  .object({
    query: querySchema.refine(
      (query) => query.parameters === undefined && query.semantic === undefined,
      "SQL parameters and semantic references require their authorized execution paths",
    ),
    dataset: datasetRecordSchema.refine(
      (dataset) => !dataset.sql,
      "SQL datasets require the SQL execution path",
    ),
    authorizationFilters: z.array(filterSchema).max(1000),
    additionalTimeRangeBounds: z
      .array(
        z
          .object({
            start: z.string().min(10).max(50),
            end: z.string().min(10).max(50),
          })
          .strict(),
      )
      .max(10)
      .optional(),
    timeRangeBounds: z
      .object({
        start: z.string().min(10).max(50),
        end: z.string().min(10).max(50),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((value) => value.query.datasetId === value.dataset.id, {
    message: "Dataset mismatch",
  });
