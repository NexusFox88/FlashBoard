import {
  databaseFailureSchema,
  validationIssuesSchema,
} from "@flash_board/schema/viewer";
/** Server errors preserve machine-readable codes without exposing request credentials. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
  get validationIssues() {
    if (this.code !== "VALIDATION_ERROR") return undefined;
    const result = validationIssuesSchema.safeParse(this.details);
    return result.success ? result.data : undefined;
  }
  get databaseFailure() {
    if (this.code !== "DATABASE_ERROR") return undefined;
    const result = databaseFailureSchema.safeParse(this.details);
    return result.success ? result.data : undefined;
  }
  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
        status: this.status,
        ...(this.requestId ? { requestId: this.requestId } : {}),
      },
    };
  }
}
export type ClientOptions = {
  baseUrl: string;
  token: string | (() => string);
  fetch?: typeof globalThis.fetch;
  /** Optional deadline for response headers and JSON body; milliseconds. */
  timeoutMs?: number;
};

export function createRequest(options: ClientOptions) {
  const timeoutMs = options.timeoutMs;
  if (
    timeoutMs !== undefined &&
    (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000)
  )
    throw new ApiError(
      0,
      "INVALID_CLIENT_OPTIONS",
      "timeoutMs must be an integer from 1 to 300000.",
    );
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const transport = options.fetch ?? globalThis.fetch;
  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    externalSignal?: AbortSignal,
  ): Promise<T> {
    const token =
      typeof options.token === "function" ? options.token() : options.token;
    const deadline =
      timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs);
    const signal =
      externalSignal && deadline
        ? AbortSignal.any([externalSignal, deadline])
        : (externalSignal ?? deadline);
    let requestId: string | undefined;
    const timeoutError = () =>
      new ApiError(
        0,
        externalSignal?.aborted ? "REQUEST_CANCELLED" : "REQUEST_TIMEOUT",
        externalSignal?.aborted
          ? "The request was cancelled."
          : "The API request exceeded its deadline. A write may already have completed; inspect saved state before retrying.",
        undefined,
        requestId,
      );
    let response: Response;
    try {
      response = await transport(`${baseUrl}/api${path}`, {
        method,
        headers: {
          ...headers,
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        ...(signal ? { signal } : {}),
      });
    } catch {
      if (signal?.aborted) throw timeoutError();
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        "Unable to reach the Flashboard API. Check BASE_URL and server availability.",
      );
    }
    const receivedId = response.headers.get("x-request-id");
    if (receivedId && /^[0-9a-f-]{36}$/i.test(receivedId))
      requestId = receivedId;
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      if (signal?.aborted) throw timeoutError();
      throw new ApiError(
        response.status,
        "INVALID_RESPONSE",
        "The API returned a non-JSON response.",
        undefined,
        requestId,
      );
    }
    if (!response.ok) {
      const error = (
        data as {
          error?: { code?: unknown; message?: unknown; details?: unknown };
        } | null
      )?.error;
      throw new ApiError(
        response.status,
        typeof error?.code === "string" ? error.code : "HTTP_ERROR",
        typeof error?.message === "string"
          ? error.message
          : "The API request failed.",
        error?.details,
        requestId,
      );
    }
    return data as T;
  }

  return request;
}
