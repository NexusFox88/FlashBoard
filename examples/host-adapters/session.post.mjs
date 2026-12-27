import { defineEventHandler, getHeader, setHeader, createError } from "h3";
export default defineEventHandler(async (event) => {
  setHeader(event, "Cache-Control", "private, no-store");
  if (
    !process.env.APP_ORIGIN ||
    getHeader(event, "origin") !== process.env.APP_ORIGIN
  )
    throw createError({ statusCode: 403 });
  const tenant = event.context.reportTenant;
  if (!tenant) throw createError({ statusCode: 401 });
  const { BI_URL, ISSUER, DASHBOARD } = process.env;
  try {
    const r = await fetch(
      BI_URL + "/api/dashboards/" + encodeURIComponent(DASHBOARD) + "/embed",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + ISSUER,
        },
        body: JSON.stringify({
          expiresIn: 120,
          allowedOrigins: [BI_URL],
          permissions: {},
          rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
        }),
      },
    );
    if (!r.ok) throw Error();
    const { url } = await r.json();
    if (new URL(url).origin !== BI_URL) throw Error();
    return { url };
  } catch {
    throw createError({ statusCode: 502 });
  }
});
