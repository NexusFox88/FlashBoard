import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const sourceUrl = new URL("../docs/brand/logo-source.jpg", import.meta.url);
const source = await readFile(sourceUrl);
// jpegtran preserves JPEG coefficients: no resize, quality reduction or re-encoding.
// Crop on 16-pixel MCU boundaries with padding outside the visible SVG viewport.
const variants = [
  {
    name: "logo",
    crop: "1184x208+304+400",
    imageWidth: 1184,
    imageHeight: 208,
    viewBox: "14 14 1160 190",
    width: 1160,
    height: 190,
    title: "FlashBoard",
  },
  {
    name: "favicon",
    crop: "192x192+304+416",
    imageWidth: 192,
    imageHeight: 192,
    viewBox: "12 3 174 174",
    width: 174,
    height: 174,
    title: "FlashBoard lightning F",
  },
];
const sizes = {};
for (const v of variants) {
  const jpeg = execFileSync("jpegtran", [
    "-copy",
    "none",
    "-optimize",
    "-crop",
    v.crop,
    fileURLToPath(sourceUrl),
  ]);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${v.viewBox}" width="${v.width}" height="${v.height}" role="img" aria-label="${v.title}"><title>${v.title}</title><image width="${v.imageWidth}" height="${v.imageHeight}" xlink:href="data:image/jpeg;base64,${jpeg.toString("base64")}"/></svg>\n`;
  await writeFile(
    new URL(`../apps/playground/public/${v.name}.svg`, import.meta.url),
    svg,
  );
  sizes[v.name] = Buffer.byteLength(svg);
}
console.log(
  JSON.stringify({
    sourceSha256: createHash("sha256").update(source).digest("hex"),
    bytes: sizes,
    format: "SVG with losslessly cropped JPEG; not path-only vector artwork",
  }),
);
