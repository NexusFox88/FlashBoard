// Keep the browser readers independent of the authoring schema graph.
// The public classic Zod schemas remain available to authors. Parity tests
// cover the subset of diagnostics and formatting consumed by the renderer.
import * as z from "zod/mini";
import { databaseReasons, isReportingTimezone } from "./viewer-rules.js";

export const databaseFailureSchema = z.strictObject({
  reason: z.enum(databaseReasons),
  retryable: z.boolean(),
});
export const validationIssuesSchema = z
  .array(
    z.strictObject({
      code: z.string().check(z.minLength(1), z.maxLength(64)),
      path: z
        .array(
          z.union([
            z.string().check(z.maxLength(128)),
            z.int().check(z.nonnegative()),
          ]),
        )
        .check(z.maxLength(40)),
      pointer: z.string().check(z.maxLength(8192)),
      message: z.string().check(z.maxLength(512)),
    }),
  )
  .check(z.maxLength(51));

export const reportingTimezoneSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(100), z.refine(isReportingTimezone));
export const metricFormatSchema = z
  .strictObject({
    style: z._default(z.enum(["number", "currency", "percent"]), "number"),
    precision: z.optional(z.int().check(z.gte(0), z.lte(12))),
    currency: z.optional(z.string().check(z.regex(/^[A-Z]{3}$/))),
  })
  .check(z.refine((f) => f.style !== "currency" || !!f.currency));
