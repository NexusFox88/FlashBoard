import { DataSourceFailure } from "./failure.js";

/** Bounds retained decoded data, not native buffers or the size of an incoming row. */
export class ResultBudget {
  private bytes = 0;
  private count = 0;
  constructor(
    private readonly maxRows = 10000,
    private readonly maxBytes = 16 * 1024 * 1024,
  ) {}
  account(value: unknown) {
    this.bytes += Buffer.byteLength(JSON.stringify(value));
    if (this.bytes > this.maxBytes)
      throw new DataSourceFailure("resource_limit");
  }
  row(value: unknown) {
    if (++this.count > this.maxRows)
      throw new DataSourceFailure("resource_limit");
    this.account(value);
  }
}
