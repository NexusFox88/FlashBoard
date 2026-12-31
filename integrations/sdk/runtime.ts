import { z } from "zod";
import {
  filterSchema,
  type Filter,
  type QueryResult,
} from "@flash_board/schema";
import type { DashboardHost } from "./index.js";
export type MetricExplanation = {
  formula: string;
  description?: string;
  filters: Filter[];
  calculatedAt: string;
  numerator?: string | number | null;
  denominator?: string | number | null;
  included?: number;
  excluded?: number;
  duplicates?: number;
};
export type Panel = {
  explanation?: MetricExplanation;
  id: string;
  title: string;
  type: "metric" | "line" | "bar" | "table";
  x?: string;
  y: string;
  selectable: boolean;
  data: QueryResult;
  canDrill?: boolean;
  records?: boolean;
  page?: { index: number; size: number; canAdvance: boolean };
};
export type DashboardResult = { charts: Panel[] };
export type Report<C> = {
  run: (
    context: C,
    input?: unknown,
    signal?: AbortSignal,
  ) => Promise<DashboardResult>;
  handle: (request: Request, context: C) => Promise<Response>;
};
export type { Filter };
export class ReportError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
  }
}
export class RequestError extends ReportError {}
const denied = () => new RequestError(403, "ACCESS_DENIED");
export const invalid = () => new RequestError(400, "INVALID_FILTERS");
export const name = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s));
const explanation = z.strictObject({
  formula: z.string().trim().min(1).max(256),
  description: z.string().trim().min(1).max(512).optional(),
});
export type ExplainOptions = z.infer<typeof explanation>;
export const chartSpec = z.strictObject({
  explain: explanation.optional(),
  id: z.string().min(1).max(128),
  title: z.string().min(1).max(200),
  type: z.enum(["metric", "bar", "line", "table"]),
  dimension: name.optional(),
  metric: name,
  limit: z.number().int().min(1).max(1000).default(200),
});
// Only the author's explicit public labels and visible filters may leave the server.
export function explain(
  options: ExplainOptions | undefined,
  filters: Filter[],
  parts?: [unknown, unknown],
) {
  if (!options) return {};
  const result: MetricExplanation = {
    formula: options.formula,
    description: options.description,
    filters,
    calculatedAt: new Date().toISOString(),
  };
  if (parts) {
    const amount = (v: unknown) => {
      const n = cell(v);
      if (
        n !== null &&
        typeof n !== "number" &&
        !(typeof n === "string" && /^-?\d+(\.\d+)?$/.test(n))
      )
        throw Error("Expected numeric input");
      return n;
    };
    result.numerator = amount(parts[0]);
    result.denominator = amount(parts[1]);
  }
  return { explanation: result };
}
const selection = z.strictObject({
  chartId: chartSpec.shape.id.optional(),
  drill: z
    .strictObject({
      chartId: chartSpec.shape.id,
      index: z.number().int().min(0).max(100000).default(0),
    })
    .optional(),
  filters: z.array(filterSchema).max(16).optional(),
  page: z
    .strictObject({
      chartId: chartSpec.shape.id,
      index: z.number().int().min(0).max(100000),
    })
    .optional(),
});
const valueSchema = z.union([
  z.number().finite(),
  z.boolean(),
  z.string().min(1).max(512),
]);
export function unique(items: string[]) {
  if (new Set(items).size !== items.length)
    throw Error("Duplicate name in report definition");
}
export function validValue(type: string, value: unknown) {
  if (type === "number")
    return typeof value === "number" && Number.isFinite(value);
  if (type === "boolean") return typeof value === "boolean";
  if (typeof value !== "string" || value.includes("\0") || value.length > 512)
    return false;
  if (type === "date")
    return (
      /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value
    );
  if (type === "timestamp")
    return (
      /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(value) &&
      Number.isFinite(Date.parse(value))
    );
  return true;
}
export function cell(value: unknown, type?: string) {
  // node-postgres maps a DATE to local midnight. Keep its civil date for the next filter.
  if (type === "date" && value instanceof Date) {
    return [
      String(value.getFullYear()).padStart(4, "0"),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  throw new Error("Invalid query result");
}
async function body(request: Request) {
  if (request.method !== "POST") throw new RequestError(405, "POST_REQUIRED");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new RequestError(415, "JSON_REQUIRED");
  const reader = request.body?.getReader();
  if (!reader) throw invalid();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    text = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 16384) {
        void reader.cancel().catch(() => {});
        throw new RequestError(413, "BODY_TOO_LARGE");
      }
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    throw error instanceof RequestError ? error : invalid();
  } finally {
    reader.releaseLock();
  }
}

type Selection = z.infer<typeof selection>;
export function createReport<C>(
  definition: { scope: string[]; timeoutMs?: number },
  host: Pick<DashboardHost<C>, "authorize" | "recheckAccess">,
  exposed: ReadonlyMap<string, { filterable?: boolean; type: string }>,
  execute: (
    request: Selection & { fixed: Filter[]; filters: Filter[] },
    context: C,
    abort: AbortSignal,
  ) => Promise<DashboardResult>,
): Report<C> {
  const timeout = z
    .number()
    .int()
    .min(1)
    .max(60000)
    .parse(definition.timeoutMs ?? 5000);
  const scope = z.array(name).min(1).max(16).parse(definition.scope);
  unique(scope);
  async function authorize(context: C) {
    let auth: Awaited<ReturnType<DashboardHost<C>["authorize"]>>;
    try {
      auth = await host.authorize(context);
    } catch {
      throw denied();
    }
    if (!auth) throw denied();
    const viewerId = auth.viewerId;
    if (viewerId !== undefined && !valueSchema.safeParse(viewerId).success)
      throw denied();
    const fixed: Filter[] = scope.map((field) => {
      const v = valueSchema.safeParse(
        Object.hasOwn(auth, field) ? auth[field] : undefined,
      );
      if (!v.success) throw denied();
      return { field, op: "eq", value: v.data };
    });
    return { fixed, viewerId };
  }
  async function run(
    context: C,
    input: unknown = {},
    signal?: AbortSignal,
  ): Promise<DashboardResult> {
    const parsed = selection.safeParse(input);
    if (!parsed.success) throw invalid();
    const filters = parsed.data.filters ?? [];
    for (const f of filters) {
      const dim = exposed.get(f.field);
      if (
        !dim?.filterable ||
        scope.includes(f.field) ||
        !["eq", "gte", "lt"].includes(f.op) ||
        (f.op !== "eq" && ["string", "boolean"].includes(dim.type)) ||
        !validValue(dim.type, f.value)
      )
        throw invalid();
    }

    const { chartId, page, drill } = parsed.data;
    if ([chartId, page, drill].filter((x) => x !== undefined).length > 1)
      throw invalid();
    const deadline = AbortSignal.timeout(timeout);
    const abort = signal ? AbortSignal.any([signal, deadline]) : deadline;

    let cancel: () => void = () => {};
    try {
      abort.throwIfAborted();
      const aborted = new Promise<never>((_, reject) => {
        cancel = () => reject(abort.reason);
        abort.addEventListener("abort", cancel, { once: true });
      });
      const result = await Promise.race([
        (async () => {
          const { fixed, viewerId } = await authorize(context);
          abort.throwIfAborted();
          const output = await execute(
            { ...parsed.data, filters, fixed },
            context,
            abort,
          );
          abort.throwIfAborted();
          if (host.recheckAccess) {
            const next = await authorize(context);
            if (
              viewerId !== next.viewerId ||
              fixed.some((f, i) => f.value !== next.fixed[i].value)
            )
              throw denied();
          }
          return output;
        })(),
        aborted,
      ]);
      abort.throwIfAborted();
      return result;
    } catch (error) {
      if (abort.aborted)
        throw new RequestError(
          deadline.aborted ? 504 : 408,
          deadline.aborted ? "QUERY_TIMEOUT" : "QUERY_CANCELLED",
        );

      if (error instanceof RequestError) throw error;
      throw new RequestError(500, "QUERY_FAILED");
    } finally {
      abort.removeEventListener("abort", cancel);
    }
  }
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  async function handle(request: Request, context: C) {
    try {
      return Response.json(
        await run(context, await body(request), request.signal),
        { headers },
      );
    } catch (error) {
      const e =
        error instanceof RequestError
          ? error
          : new RequestError(500, "REPORT_UNAVAILABLE");
      return Response.json({ error: e.code }, { status: e.status, headers });
    }
  }
  return { run, handle };
}
