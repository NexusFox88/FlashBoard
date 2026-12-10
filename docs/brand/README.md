# FlashBoard brand assets

logo-source.jpg is the user's original 1792 × 1008 JPEG, retained unchanged. The approved identity combines a lightning-shaped F with lashBoard; do not add another F or substitute a typeset wordmark.

Run node scripts/brand-assets.mjs from the repository root to regenerate the public logo.svg and favicon.svg. The generator requires jpegtran (libjpeg-turbo). It losslessly crops on JPEG MCU boundaries and optimizes entropy coding, then embeds only the required region in each SVG. No resizing or quality reduction is applied. The visible decoded RGB pixels match the original exactly; the favicon isolates the existing F without redrawing it. These are self-contained SVG containers, not resolution-independent path artwork. They preserve the source's white background, compression and detail. Scaling still uses raster interpolation. A genuinely lossless path-only reconstruction cannot be established from a JPEG alone.

The original logo region is 318 414 1160 190; the icon region is 316 419 174 174. After padded lossless crops, their SVG viewports are 14 14 1160 190 and 12 3 174 174. Logo SVG is 66,340 bytes and favicon SVG is 10,768 bytes, down from about 230 KB each. Keep the original aspect ratios, colors and white background. Do not invert or recolor the logo in dark mode. Use the wordmark on white and keep it separate from customer-owned iframe content.

UI primary blue is #0756b8; supporting teal is #009da5, with #008b92 for chart contrast on light surfaces. These are interface palette choices, not claims that the JPEG contains a single flat color. Preserve semantic error/warning colors and additional categorical chart colors. The studio, renderer and generated host share this direction without changing protocol/package names.

## Transparent marketing wordmark

README and the interactive showcase use logo-transparent.svg (a self-contained SVG wrapping alpha-enabled WebP), with logo-transparent.webp as its source. This derivative removes the white background with the image-generation tool; it is not claimed to preserve every source pixel. The original JPEG and existing lossless product assets remain available unchanged.

The edit prompt was: “Remove ONLY the white background, output genuine transparent alpha. Preserve the existing blue lightning-shaped F and the exact lashBoard lettering, typography, contours, relative spacing, proportions, blue and teal colors. Do not redesign, add a second F, shadows, outlines, textures, a checkerboard or a background.” The generated PNG was encoded as WebP with alpha preserved, then framed in SVG without a background rectangle. Do not run the lossless JPEG generator to regenerate this transparent derivative.

## Data architecture illustration

architecture.svg is the canonical, hand-authored flat SVG used in README and Mintlify. It embeds the project's Host Grotesk font and selected vendor paths for standalone rendering. Vendor originals and their CC0 license/source notice are in vendors/. No 2.5D projection or externally loaded image is required. The diagram groups data sources at the deployment boundary; logos do not imply default-image availability or vendor endorsement. Text-only names are intentional where no suitable icon was available.
