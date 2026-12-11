import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const worker = fileURLToPath(new URL("./worker.py", import.meta.url));
const maxRequest = 1024 * 1024;
const maxResponse = 16 * 1024 * 1024;

export class ConnectorTransportError extends Error {
  constructor(code) {
    super(code);
    this.name = "ConnectorTransportError";
    this.code = code;
  }
}

/** Private backend transport. Caller owns admission control and credentials. */
export function requestConnector(
  python,
  request,
  { timeoutMs = 30000, signal, workerPath = worker, errorCodes = [] } = {},
) {
  if (
    typeof python !== "string" ||
    !python ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 120000
  ) {
    return Promise.reject(new ConnectorTransportError("INVALID_CONFIGURATION"));
  }
  let input;
  try {
    input = JSON.stringify(request);
    if (typeof input !== "string" || Buffer.byteLength(input) > maxRequest)
      throw new Error();
  } catch {
    return Promise.reject(new ConnectorTransportError("INVALID_REQUEST"));
  }
  if (signal?.aborted)
    return Promise.reject(new ConnectorTransportError("CANCELLED"));
  return new Promise((resolve, reject) => {
    // No shell and no credential-bearing argv. Drop Python path injection variables.
    const env = { ...process.env };
    delete env.PYTHONPATH;
    delete env.PYTHONHOME;
    const child = spawn(python, [workerPath], {
      env,
      stdio: ["pipe", "pipe", "ignore"],
    });
    const chunks = [];
    let bytes = 0;
    let failure;
    let finished = false;
    const stop = (code) => {
      failure ??= code;
      child.kill("SIGKILL");
    };
    const abort = () => stop("CANCELLED");
    const timer = setTimeout(() => stop("TIMEOUT"), timeoutMs);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    child.stdin.on("error", () => stop("WORKER_FAILED"));
    child.on("error", () => {
      failure ??= "WORKER_FAILED";
    });
    child.stdout.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > maxResponse + 1) stop("RESULT_TOO_LARGE");
      else if (!failure) chunks.push(chunk);
    });
    child.on("close", (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (failure || code !== 0)
        return reject(new ConnectorTransportError(failure ?? "WORKER_FAILED"));
      try {
        const response = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (
          !response ||
          response.version !== 1 ||
          Object.hasOwn(response, "result") === Object.hasOwn(response, "error")
        )
          throw new Error();
        if (response.error) {
          const allowed = [
            ...errorCodes,
            "INVALID_REQUEST",
            "CONNECTOR_ERROR",
            "CONNECTOR_NOT_FOUND",
            "DRIVER_UNAVAILABLE",
            "UNSUPPORTED_QUERY",
            "RESULT_TOO_LARGE",
          ];
          if (!allowed.includes(response.error.code)) throw new Error();
          return reject(new ConnectorTransportError(response.error.code));
        }
        resolve(response.result);
      } catch {
        reject(new ConnectorTransportError("INVALID_RESPONSE"));
      }
    });
    child.stdin.end(input);
  });
}
