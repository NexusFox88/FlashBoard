import type { ResultChartProps } from "@flash_board/react/chart";
import { InputError, type Mapping } from "./studio-live";
import type { Settings } from "./studio-data";
import { version } from "../package.json";

const pageSize = new Set([
  "limit",
  "page_size",
  "per_page",
  "pageSize",
  "size",
]);
export function previewURL(text: string) {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new InputError("Enter a complete HTTPS URL or a local test URL.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw new InputError("Use HTTPS. HTTP is allowed only for localhost.");
  if (url.password || url.username || text.includes("#") || /[\s\\]/.test(text))
    throw new InputError(
      "Remove credentials, spaces and fragments from the URL.",
    );
  const seen = new Set<string>();
  for (const [name, value] of url.searchParams) {
    const size = pageSize.has(name);
    if (
      seen.has(name) ||
      (!size && !["page", "offset", "skip"].includes(name)) ||
      !/^\d{1,9}$/.test(value) ||
      (size && (!Number(value) || Number(value) > 1000))
    )
      throw new InputError(
        "Only numeric page, offset, skip and page sizes up to 1,000 are supported. Never paste tokens.",
      );
    seen.add(name);
  }
  return url;
}

// Only a structural mapping is included in the download. The host chooses the
// signed-in route and provides any filter value when rendering the component.
export function liveComponent(
  runtime: string,
  props: ResultChartProps,
  settings: Settings,
  mapping: Mapping,
) {
  const { data, title, onSelect, ...presentation } = props;
  const { op, dimension, measure, filter, match } = settings;
  const definition = {
    group: { op, dimension, measure, filter: match ? filter : "" },
    mapping,
    presentation: { ...presentation, title: "Report" },
    formats: data.formats,
    valueField: data.columns.at(-1),
  };
  const config = JSON.stringify(definition, null, 2).replace(
    /[<&>\u2028-\u202e\u2066-\u2069]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
  return `"use client";

// npm install @flash_board/react@${version}
// <Report endpoint="/api/report" scopeKey={viewerScope}${match ? " filterValue={activeFilter}" : ""} />
// Render only for a signed-in viewer. Never put tokens in props or URLs.
import "@flash_board/react/styles.css";
${runtime.replace(/^"use client";\s*/, "")}

export default reportFactory(${config});
`;
}
