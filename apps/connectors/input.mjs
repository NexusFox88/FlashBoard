import { z } from "zod";
import {
  datasetInputSchema,
  filterSchema,
  querySchema,
} from "@flash_board/schema";

export const executeInput = z
  .object({
    query: querySchema,
    dataset: datasetInputSchema.safeExtend({ id: z.string().min(1).max(128) }),
    authorizationFilters: z.array(filterSchema).max(1000),
  })
  .strict()
  .refine((value) => value.query.datasetId === value.dataset.id, {
    message: "Dataset mismatch",
  });
