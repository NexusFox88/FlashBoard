export class ConnectorTransportError extends Error {
  readonly code: string;
}
export function requestConnector(
  python: string,
  request: unknown,
  options?: {
    timeoutMs?: number;
    signal?: AbortSignal;
    workerPath?: string;
    errorCodes?: string[];
  },
): Promise<unknown>;
