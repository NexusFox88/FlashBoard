# FlashBoard brand assets

logo-source.jpg is the user's original 1792 × 1008 JPEG, retained unchanged. The approved identity combines a lightning-shaped F with lashBoard; do not add another F or substitute a typeset wordmark.

Run `node scripts/brand-assets.mjs` to regenerate the studio wordmark and sync the showcase icon. The wordmark uses jpegtran (libjpeg-turbo) to losslessly crop the source JPEG on MCU boundaries and embed the result in an SVG. The visible region is 318 414 1160 190 in the original and 14 14 1160 190 after padding. Keep this wordmark on white, separate from customer-owned iframe content.

## Browser icon

The canonical icon in `apps/playground/public/favicon.svg` uses two blue vector paths on a transparent canvas. It follows the lightning F from the wordmark, with brighter fills for dark tabs. Keep the background and cutouts transparent. Run the brand script above and `npm run docs:site` after editing it to sync the showcase and Mintlify.

UI primary blue is #0756b8; supporting teal is #009da5, with #008b92 for chart contrast on light surfaces. These are interface palette choices, not claims that the JPEG contains a single flat color. Preserve semantic error/warning colors and additional categorical chart colors. The studio, renderer and generated host share this direction without changing protocol/package names.

## Transparent marketing wordmark

README and the interactive showcase use logo-transparent.svg (a self-contained SVG wrapping alpha-enabled WebP), with logo-transparent.webp as its source. This derivative removes the white background with the image-generation tool; it is not claimed to preserve every source pixel. The original JPEG and existing lossless product assets remain available unchanged.

The edit prompt was: “Remove ONLY the white background, output genuine transparent alpha. Preserve the existing blue lightning-shaped F and the exact lashBoard lettering, typography, contours, relative spacing, proportions, blue and teal colors. Do not redesign, add a second F, shadows, outlines, textures, a checkerboard or a background.” The generated PNG was encoded as WebP with alpha preserved, then framed in SVG without a background rectangle. Do not run the lossless JPEG generator to regenerate this transparent derivative.

## Data architecture illustration

architecture.svg is the canonical, hand-authored flat SVG used in README and Mintlify. It embeds the project's Host Grotesk font and selected vendor paths for standalone rendering. Vendor originals and their CC0 license/source notice are in vendors/. No 2.5D projection or externally loaded image is required. The diagram groups data sources at the deployment boundary; logos do not imply default-image availability or vendor endorsement. Text-only names are intentional where no suitable icon was available.
