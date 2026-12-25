import type { QueryResult } from "@flash_board/schema";

/** RFC-style comma separated records. Strings are neutralized for spreadsheet formula execution. */
export function queryResultToCsv(result: QueryResult): string {
  if (result.exportCsv === false)
    throw new Error("This session cannot export CSV");
  const cell = (value: unknown): string => {
    let text =
      value == null
        ? ""
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
    // Keep numeric values numeric; database strings stay text when they could execute as formulas.
    if (
      typeof value !== "number" &&
      /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(text)
    )
      text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return (
    [
      result.columns.map(cell).join(","),
      ...result.rows.map((row) =>
        result.columns.map((name) => cell(row[name])).join(","),
      ),
    ].join("\r\n") + "\r\n"
  );
}
export type CsvExport = {
  format: "csv";
  content: string;
  rowCount: number;
  truncated: boolean;
  columns: string[];
};
