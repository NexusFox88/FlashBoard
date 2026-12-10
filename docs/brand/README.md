# FlashBoard brand assets

logo-source.jpg is the user's original 1792 × 1008 JPEG, retained unchanged. The approved identity combines a lightning-shaped F with lashBoard; do not add another F or substitute a typeset wordmark.

Run node scripts/brand-assets.mjs from the repository root to regenerate the public logo.svg and favicon.svg. Both SVG files embed the exact original JPEG bytes. Their viewBox crops exterior whitespace; the favicon isolates the existing F without redrawing it. These are self-contained SVG containers, not resolution-independent path artwork. They preserve the source's white background, compression and detail. Scaling still uses raster interpolation. A genuinely lossless path-only reconstruction cannot be established from a JPEG alone.

The logo viewport is 318 414 1160 190; the icon viewport is 316 419 174 174. Keep the original aspect ratios, colors and white background. Do not invert or recolor the logo in dark mode. Use the wordmark on white and keep it separate from customer-owned iframe content.

UI primary blue is #0756b8; supporting teal is #009da5, with #008b92 for chart contrast on light surfaces. These are interface palette choices, not claims that the JPEG contains a single flat color. Preserve semantic error/warning colors and additional categorical chart colors. The studio, renderer and generated host share this direction without changing protocol/package names.
