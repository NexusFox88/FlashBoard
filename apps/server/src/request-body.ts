import type { IncomingMessage } from "node:http";
import { ApiError } from "./errors.js";

/** Bound retained bytes and elapsed upload time, including clients that stop sending. */
export function readJsonBody(
  req: IncomingMessage,
  timeoutMs: number,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    const cleanup = () => {
      clearTimeout(timer);
      req.off("data", data);
      req.off("end", end);
      req.off("aborted", aborted);
      req.off("error", aborted);
    };
    const fail = (status: number, code: string, message: string) => {
      cleanup();
      // An aborted IncomingMessage can emit error after aborted. Consume that
      // transport error while the HTTP handler finishes the response.
      req.once("error", () => {});
      req.pause();
      reject(new ApiError(status, code, message));
    };
    const data = (chunk: Buffer) => {
      length += chunk.length;
      if (length > 1024 * 1024)
        return fail(413, "BODY_TOO_LARGE", "JSON body exceeds 1MB");
      chunks.push(chunk);
    };
    const end = () => {
      cleanup();
      if (!length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(
          new ApiError(400, "INVALID_JSON", "Request body must be valid JSON"),
        );
      }
    };
    const aborted = () =>
      fail(400, "REQUEST_ABORTED", "Request body was interrupted");
    const timer = setTimeout(
      () =>
        fail(
          408,
          "BODY_TIMEOUT",
          "Request body did not arrive before its deadline",
        ),
      timeoutMs,
    );
    req.on("data", data);
    req.once("end", end);
    req.once("aborted", aborted);
    req.once("error", aborted);
    if (req.destroyed) aborted();
    else if (req.readableEnded) end();
    else if (Number(req.headers["content-length"]) > 1024 * 1024)
      fail(413, "BODY_TOO_LARGE", "JSON body exceeds 1MB");
  });
}
