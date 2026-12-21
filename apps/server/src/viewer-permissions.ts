import { createHash, createHmac } from "node:crypto";
import type {
  Chart,
  Dashboard,
  EmbedInput,
  ViewerPermissions,
  chartQueryInputSchema,
} from "@flash_board/schema";
import { intersectAnalytics } from "./viewer-analytics.js";
import { fail } from "./errors.js";

export function restrictPermissions(
  dashboard: Dashboard,
  grant?: ViewerPermissions,
): ViewerPermissions | undefined {
  const cap = dashboard.permissions;
  if (!grant && !cap) return;
  const permits = (
    key:
      | "filters"
      | "comparison"
      | "drill"
      | "details"
      | "explain"
      | "exportCsv",
  ) => (!cap || cap[key] === true) && (!grant || grant[key] === true);
  const controls = new Set([
    ...(dashboard.filters ?? []).map((c) => c.field),
    ...(dashboard.dateFilters ?? []).map((c) => c.id),
  ]);
  return {
    analytics: intersectAnalytics(
      cap?.analytics,
      grant?.analytics,
      permits("filters"),
    ),
    filters: permits("filters"),
    comparison: permits("comparison"),
    drill: permits("drill"),
    details: permits("details"),
    explain: permits("explain"),
    exportCsv: permits("exportCsv"),
    stateControls: [...new Set(grant?.stateControls ?? [])].filter(
      (id) => controls.has(id) && (!cap || cap.stateControls?.includes(id)),
    ),
    statePaths: !!grant?.statePaths && (!cap || !!cap.statePaths),
    actions: [...new Set(grant?.actions ?? [])].filter(
      (name) => permits("details") && cap?.actions?.includes(name),
    ),
  };
}

// Compare the operator's tenant equality, independent of the issuing credential,
// without exposing a globally linkable ID. Never use this to authorize a query.
export function previewTenantScope(
  secret: string,
  draft: NonNullable<Dashboard["preview"]>,
  dashboardId: string,
  tenantField: string,
  policy: EmbedInput,
) {
  const equalities = policy.rowFilters?.filter(
    (f) => f.field === tenantField && f.op === "eq",
  );
  if (equalities?.length !== 1) return;
  const value = equalities[0].value;
  if (typeof value !== "string" && typeof value !== "number") return;
  const marker = (...parts: unknown[]) =>
    createHmac("sha256", secret)
      .update("preview-tenant-v1\0")
      .update(
        JSON.stringify([
          draft.draftId,
          draft.draftVersion,
          dashboardId,
          tenantField,
          typeof value,
          ...parts,
        ]),
      )
      .digest("base64url");
  return { dimension: marker("dimension"), member: marker("member", value) };
}

// A renderer may reuse selections across renewed tokens only within this scope.
// No timestamps or session IDs. Login grouping and row restrictions stay private.
export function viewerScope(
  secret: string,
  dashboardId: string,
  input: EmbedInput,
  permissions: ViewerPermissions | undefined,
  issuer?: string,
) {
  return createHmac("sha256", secret)
    .update("viewer-scope-v1\0")
    .update(
      JSON.stringify([
        dashboardId,
        issuer,
        input.controlOrigin,
        input.accessKey,
        input.quotaKey,
        input.identity,
        input.rowFilters ?? [],
        permissions,
      ]),
    )
    .digest("base64url");
}

const isRaw = (chart: Chart) =>
  !chart.query.semantic && !chart.query.metrics?.length;

export function viewerDashboard(
  dashboard: Dashboard,
  claims: {
    permissions?: ViewerPermissions;
    viewerScope?: string;
    theme?: EmbedInput["theme"];
    controlOrigin?: string;
  } | null,
): Dashboard {
  if (!claims) return dashboard;
  const p = claims.permissions;
  const scoped = {
    ...dashboard,
    viewerScope: claims.viewerScope,
    theme: claims.theme,
    controlOrigin: claims.controlOrigin,
  };
  if (!p) return scoped;
  const charts = dashboard.charts
    .filter((c) => p.details || !isRaw(c))
    .map((c) => ({
      ...c,
      action:
        p.details &&
        (isRaw(c) || p.drill) &&
        c.action &&
        p.actions?.includes(c.action.name)
          ? c.action
          : undefined,
      showExplanation: p.explain ? c.showExplanation : undefined,
      drilldown:
        p.drill && c.drilldown
          ? {
              ...c.drilldown,
              details: p.details ? c.drilldown.details : undefined,
            }
          : undefined,
    }));
  const visible = new Set(charts.map((c) => c.id));
  const result: Dashboard = {
    ...scoped,
    permissions: p,
    charts,
    filters: p.filters
      ? dashboard.filters
          ?.map((f) => ({
            ...f,
            targets: f.targets?.filter((t) => visible.has(t.chartId)),
          }))
          .filter((f) => !f.targets || f.targets.length)
      : undefined,
    dateFilters: dashboard.dateFilters
      ?.filter((f) => (f.comparison ? p.comparison : p.filters))
      .map((f) => ({
        ...f,
        targets: f.targets.filter((t) => visible.has(t.chartId)),
      }))
      .filter((f) => f.targets.length),
  };
  // A partial read-back would silently drop a private selection on return.
  const controls = [
    ...(result.filters ?? []).map((f) => f.field),
    ...(result.dateFilters ?? []).map((f) => f.id),
  ];
  const paths = charts.some((c) => c.drilldown);
  if (
    (controls.length || paths) &&
    controls.every((key) => p.stateControls?.includes(key)) &&
    (!paths || p.statePaths)
  ) {
    result.bookmarkFingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          "bookmark-v1",
          result.id,
          result.preview,
          result.filters,
          result.dateFilters,
          charts.map((c) => [c.id, c.type, c.query, c.drilldown]),
          p.filters,
          p.comparison,
          p.details,
          p.drill,
        ]),
      )
      .digest("hex");
  }
  return result;
}

export function authorizeChart(
  p: ViewerPermissions | undefined,
  chart: Chart,
  input: ReturnType<typeof chartQueryInputSchema.parse>,
  dashboard: Dashboard,
  csv = false,
) {
  if (!p) return;
  const deny = (action: string) =>
    fail(403, "VIEWER_OPERATION_DENIED", "This session cannot " + action);
  if (csv && !p.exportCsv) deny("export CSV");
  if (!p.details && (isRaw(chart) || input.drill?.details))
    deny("view source rows");
  if (!p.drill && input.drill) deny("drill into a chart");
  if (!p.explain && input.explain) deny("request an explanation");
  if (
    !p.filters &&
    (input.filters?.length || Object.keys(input.parameters ?? {}).length)
  )
    deny("change filters");
  for (const id of Object.keys(input.dateFilters ?? {})) {
    const control = dashboard.dateFilters?.find((c) => c.id === id);
    if (control?.comparison ? !p.comparison : !p.filters)
      deny("change this date selection");
  }
}
