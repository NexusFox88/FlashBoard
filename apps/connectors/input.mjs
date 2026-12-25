import { z } from "zod";
import {
  datasetRecordSchema,
  filterSchema,
  querySchema,
} from "@flash_board/schema";

/** Trusted server compiler output, never accepted from an HTTP/viewer request. */
export const statementInput = z
  .object({
    segments: z.array(z.string().max(262144)).min(1).max(20001),
    values: z
      .array(
        z.union([z.string().max(262144), z.number(), z.boolean(), z.null()]),
      )
      .max(20000),
    limit: z.number().int().min(1).max(1000),
    describe: z.boolean(),
  })
  .strict()
  .refine((value) => value.segments.length === value.values.length + 1);

const comparisonBucket = z
  .object({
    key: z.string().min(10).max(50),
    start: z.string().min(10).max(50),
    end: z.string().min(10).max(50),
  })
  .strict();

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
    calendarBuckets: z
      .array(
        z
          .object({
            current: comparisonBucket.nullable(),
            previous: comparisonBucket.nullable(),
          })
          .strict(),
      )
      .max(1000)
      .optional(),
    comparisonBounds: z
      .object({
        series: z
          .array(
            z
              .object({
                current: comparisonBucket.nullable(),
                previous: comparisonBucket.nullable(),
              })
              .strict(),
          )
          .max(1000)
          .optional(),
        current: z
          .object({
            start: z.string().min(10).max(50),
            end: z.string().min(10).max(50),
          })
          .strict(),
        previous: z
          .object({
            start: z.string().min(10).max(50),
            end: z.string().min(10).max(50),
          })
          .strict(),
      })
      .strict()
      .optional(),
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
