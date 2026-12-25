import { createClient } from "@supabase/supabase-js";
// The two local services use different loopback ports in place of a hosted gateway.
export function supabase(token, env = process.env) {
  const local = Boolean(env.LOCAL_AUTH);
  return createClient(
    local ? env.LOCAL_AUTH : env.SUPABASE_URL,
    env.SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        ...(token ? { headers: { Authorization: "Bearer " + token } } : {}),
        ...(local
          ? {
              fetch: (url, init) => {
                const { pathname, search } = new URL(url);
                const prefix = pathname.startsWith("/auth/v1/")
                  ? "/auth/v1"
                  : "/rest/v1";
                if (!pathname.startsWith(prefix + "/"))
                  throw Error("Unsupported fixture service");
                return fetch(
                  (prefix === "/auth/v1" ? env.LOCAL_AUTH : env.LOCAL_REST) +
                    pathname.slice(prefix.length) +
                    search,
                  { ...init, cache: "no-store" },
                );
              },
            }
          : {}),
      },
    },
  );
}
