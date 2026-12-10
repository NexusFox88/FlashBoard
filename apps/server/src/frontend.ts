import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";

const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};
/** Resolve only the build's public routes; never expose the working directory. */
export async function frontend(
  directory: string,
  embedParentOrigins?: string[],
) {
  const embedPolicy =
    embedParentOrigins === undefined
      ? undefined
      : `frame-ancestors ${embedParentOrigins.length ? embedParentOrigins.join(" ") : "'none'"}`;
  const root = await realpath(directory);
  const entry = await realpath(resolve(root, "index.html"));
  if (!entry.startsWith(root + sep) || !(await stat(entry)).isFile())
    throw new Error(
      "STATIC_DIR must contain a regular index.html within its root",
    );
  return async (req: IncomingMessage, res: ServerResponse, path: string) => {
    if (path === "/api" || path.startsWith("/api/")) return false;
    const error = (status: number) => {
      res.writeHead(status, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(
        req.method === "HEAD"
          ? undefined
          : status === 405
            ? "Method not allowed"
            : "Not found",
      );
      return true;
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      return error(405);
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return error(404);
    }
    if (
      decoded.includes("\\") ||
      decoded.includes("\0") ||
      decoded.split("/").some((p) => p.startsWith("."))
    )
      return error(404);
    const isPage =
      decoded === "/" || /^\/embed\/[A-Za-z0-9_-]+\/?$/.test(decoded);
    const isAsset =
      /^\/(assets|fonts)\/[A-Za-z0-9_./-]+$/.test(decoded) ||
      decoded === "/logo.svg" ||
      decoded === "/favicon.svg";
    if (!isPage && !isAsset) return error(404);
    const candidate = resolve(root, isPage ? "index.html" : decoded.slice(1));
    if (!candidate.startsWith(root + sep)) return error(404);
    const contentType = mime[extname(candidate)];
    if (!contentType) return error(404);
    try {
      const target = await realpath(candidate);
      if (!target.startsWith(root + sep) || !(await stat(target)).isFile())
        return error(404);
      const data = await readFile(target);
      const framePolicy =
        decoded === "/"
          ? "frame-ancestors 'none'"
          : isPage
            ? embedPolicy
            : undefined;
      res.writeHead(200, {
        ...(framePolicy ? { "Content-Security-Policy": framePolicy } : {}),
        "Content-Type": contentType,
        "Content-Length": data.length,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": decoded.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      });
      res.end(req.method === "HEAD" ? undefined : data);
      return true;
    } catch (errorValue) {
      if (
        ["ENOENT", "ENOTDIR", "EACCES"].includes(
          (errorValue as NodeJS.ErrnoException).code ?? "",
        )
      )
        return error(404);
      throw errorValue;
    }
  };
}
