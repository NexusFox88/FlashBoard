// This starter stays dependency-free; never include supplied values in errors.
export function readHostConfig(env) {
  const invalid = (name) => {
    throw new Error(`Invalid ${name}; check the starter configuration guide`);
  };
  const required = (name) => {
    const value = env[name];
    if (typeof value !== "string" || !value) invalid(name);
    return value;
  };
  const origin = (name) => {
    const value = required(name);
    let url;
    try {
      url = new URL(value);
    } catch {
      invalid(name);
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      /[\s\\]/u.test(value)
    )
      invalid(name);
    return url;
  };
  const integer = (name, fallback, min, max) => {
    const raw = env[name] ?? String(fallback);
    if (!/^\d+$/.test(raw)) invalid(name);
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < min || value > max)
      invalid(name);
    return value;
  };
  const api = origin("FLASHBOARD_URL");
  const iframeOrigin = origin("FLASHBOARD_IFRAME_ORIGIN").origin;
  const hostOrigin = origin("HOST_ORIGIN");
  const admin = required("FLASHBOARD_ADMIN_TOKEN");
  if (!/^[\x21-\x7e]{32,4096}$/.test(admin)) invalid("FLASHBOARD_ADMIN_TOKEN");
  const dashboard = required("FLASHBOARD_DASHBOARD_ID");
  const sessionTtl = integer("SESSION_TTL_SECONDS", 900, 10, 3600);
  const port = integer("PORT", hostOrigin.port || 4175, 1, 65535);
  let rowFilters;
  try {
    rowFilters = JSON.parse(required("FLASHBOARD_ROW_FILTERS"));
  } catch {
    invalid("FLASHBOARD_ROW_FILTERS");
  }
  if (!Array.isArray(rowFilters)) invalid("FLASHBOARD_ROW_FILTERS");
  let permissions;
  if (env.FLASHBOARD_VIEWER_PERMISSIONS !== undefined) {
    try {
      permissions = JSON.parse(env.FLASHBOARD_VIEWER_PERMISSIONS);
    } catch {
      invalid("FLASHBOARD_VIEWER_PERMISSIONS");
    }
    if (
      !permissions ||
      typeof permissions !== "object" ||
      Array.isArray(permissions)
    )
      invalid("FLASHBOARD_VIEWER_PERMISSIONS");
  }
  let identity;
  if (env.FLASHBOARD_IDENTITY !== undefined) {
    try {
      identity = JSON.parse(env.FLASHBOARD_IDENTITY);
    } catch {
      invalid("FLASHBOARD_IDENTITY");
    }
    if (!identity || typeof identity !== "object" || Array.isArray(identity))
      invalid("FLASHBOARD_IDENTITY");
  }
  return {
    ...(permissions === undefined ? {} : { permissions }),
    ...(identity === undefined ? {} : { identity }),
    api,
    iframeOrigin,
    hostOrigin,
    admin,
    dashboard,
    sessionTtl,
    port,
    rowFilters,
  };
}
