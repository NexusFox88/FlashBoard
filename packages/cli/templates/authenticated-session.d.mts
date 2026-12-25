export interface AuthenticatedGrant<Filter = unknown> {
  dashboardId: string;
  rowFilters: Filter[];
  /** Server-derived viewer operations. An empty object allows summaries only. */
  permissions?: {
    filters?: boolean;
    comparison?: boolean;
    drill?: boolean;
    details?: boolean;
    explain?: boolean;
    exportCsv?: boolean;
    stateControls?: string[];
    statePaths?: boolean;
    actions?: string[];
  };
  /** Stable opaque tenant/user quota identity from trusted host policy, not the browser. */
  quotaKey?: string;
  /** Opaque application login-session key for grouped revocation; never accept from browser policy. */
  accessKey?: string;
  /** Derived by the host backend, keyed by SQL dataset ID. Never read from a browser request. */
  identity?: Record<string, Record<string, string | number | boolean | null>>;
}
export function createAuthenticatedSessionHandler<
  Principal,
  Filter = unknown,
>(options: {
  hostOrigin: string;
  authenticate(request: Request): Principal | null | Promise<Principal | null>;
  authorize(
    principal: Principal,
  ):
    | AuthenticatedGrant<Filter>
    | null
    | Promise<AuthenticatedGrant<Filter> | null>;
  issue(
    grant: AuthenticatedGrant<Filter>,
  ):
    | { url: string; expiresAt: string }
    | Promise<{ url: string; expiresAt: string }>;
}): (request: Request) => Promise<Response>;
