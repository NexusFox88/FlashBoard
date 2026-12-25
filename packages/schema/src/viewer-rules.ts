export const databaseReasons = [
  "authentication",
  "permission",
  "connection",
  "tls",
  "source_changed",
  "invalid_query",
  "timeout",
  "cancelled",
  "resource_limit",
  "unavailable",
  "unknown",
] as const;
export function isReportingTimezone(value: string) {
  if (value !== "UTC" && !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(value))
    return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
