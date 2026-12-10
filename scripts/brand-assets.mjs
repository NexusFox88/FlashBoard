import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const source = await readFile(
  new URL("../docs/brand/logo-source.jpg", import.meta.url),
);
const data = source.toString("base64");
// Preserve the supplied JPEG byte-for-byte. Viewports remove exterior whitespace only.
const asset = (viewBox, width, height, title) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${viewBox}" width="${width}" height="${height}" role="img" aria-label="${title}"><title>${title}</title><image x="0" y="0" width="1792" height="1008" xlink:href="data:image/jpeg;base64,${data}"/></svg>\n`;
await writeFile(
  new URL("../apps/playground/public/logo.svg", import.meta.url),
  asset("318 414 1160 190", 1160, 190, "FlashBoard"),
);
await writeFile(
  new URL("../apps/playground/public/favicon.svg", import.meta.url),
  asset("316 419 174 174", 174, 174, "FlashBoard lightning F"),
);
console.log(
  JSON.stringify({
    sourceSha256: createHash("sha256").update(source).digest("hex"),
    format: "SVG with original embedded JPEG; not path-only vector artwork",
  }),
);
