import { AsyncLocalStorage } from "node:async_hooks";
export const databaseExecution = new AsyncLocalStorage<AbortSignal>();
export const databaseSignal = () => databaseExecution.getStore();
export function databaseDeadline(ms: number) {
  const signal = databaseSignal();
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(ms)])
    : AbortSignal.timeout(ms);
}
export function onDatabaseAbort(stop: () => void) {
  const signal = databaseSignal();
  signal?.addEventListener("abort", stop, { once: true });
  if (signal?.aborted) stop();
  return () => signal?.removeEventListener("abort", stop);
}
