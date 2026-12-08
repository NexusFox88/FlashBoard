/** Deployment-owned exact origins, never a header supplied by the embed caller. */
export function parseEmbedParents(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  try {
    const list: unknown = typeof value === "string" ? JSON.parse(value) : value;
    if (!Array.isArray(list) || list.length > 50) throw new Error();
    const origins = [
      ...new Set(
        list.map((entry: unknown) => {
          if (
            typeof entry !== "string" ||
            entry.length > 2048 ||
            /[\s*;'"\\]/.test(entry)
          )
            throw new Error();
          const url = new URL(entry);
          if (
            !["http:", "https:"].includes(url.protocol) ||
            url.hostname.includes(":") ||
            url.username ||
            url.password ||
            url.pathname !== "/" ||
            url.search ||
            url.hash
          )
            throw new Error();
          return url.origin;
        }),
      ),
    ];
    if (origins.join(" ").length > 4096) throw new Error();
    return origins;
  } catch {
    throw new Error(
      "EMBED_PARENT_ORIGINS must be a JSON array of at most 50 HTTP(S) origins without credentials, paths, IPv6 literals, wildcards or directives (4096-character total limit)",
    );
  }
}
