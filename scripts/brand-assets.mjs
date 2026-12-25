import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const sourceUrl = new URL("../docs/brand/logo-source.jpg", import.meta.url);
const source = await readFile(sourceUrl);
// jpegtran preserves JPEG coefficients: no resize, quality reduction or re-encoding.
// Crop on 16-pixel MCU boundaries with padding outside the visible SVG viewport.
const jpeg = execFileSync("jpegtran", [
  "-copy",
  "none",
  "-optimize",
  "-crop",
  "1184x208+304+400",
  fileURLToPath(sourceUrl),
]);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="14 14 1160 190" width="1160" height="190" role="img" aria-label="FlashBoard"><title>FlashBoard</title><image width="1184" height="208" xlink:href="data:image/jpeg;base64,${jpeg.toString("base64")}"/></svg>\n`;
const studio = new URL("../apps/playground/public/", import.meta.url);
await writeFile(new URL("logo.svg", studio), svg);

// The vector icon is separate from the white JPEG wordmark.
const icon = await readFile(new URL("favicon.svg", studio));
await writeFile(
  new URL("../apps/showcase/public/favicon.svg", import.meta.url),
  icon,
);
console.log(
  JSON.stringify({
    sourceSha256: createHash("sha256").update(source).digest("hex"),
    bytes: { logo: Buffer.byteLength(svg), favicon: icon.length },
  }),
);
