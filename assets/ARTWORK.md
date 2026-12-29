# Artwork style

Use the built-in imagegen skill for new raster artwork. Inspect the existing
images before generating replacements or additions. The exact prompts for this
replacement set are recorded in [artwork-prompts.json](artwork-prompts.json).

## Products

Match `products/L001.webp` and `products/L005.webp`: realistic 3D studio product
rendering with tangible materials, visible thickness, three-quarter perspective,
soft upper-left lighting and subtle contact shadows on a seamless near-white
background. Show the complete item, with consistent scale and comfortable margins.
Cloth needs folds and weave; metal, plastic and glass need believable reflections.
Match the listing's product, colour, contents and visible specifications.

Export square 600 × 600 WebP files under 80 KB into `products/demo/` for samples
or `products/` for confirmed live listings. Use one image per distinct product.
Do not bake sample notices, prices or promotion badges into images. The owner has
explicitly approved pixel-level **ZED SUPPLY / ZS branding** on sample artwork.
Generate the clean 3D subject first, then run `npm run brand:artwork` to apply exact,
consistent inscriptions without changing the illustrated product. This supersedes
the earlier no-watermark rule. Do not brand third-party seller photos as Zed Supply
designs without appropriate authorization.
Avoid readable letters or numbers on the product itself (alphabet puzzles, keypads,
labels): image generators misspell them. Prompt for blank, shape or picture
versions instead, and check every visible character before accepting an image.
The L041 listing now uses `products/demo/L041-shapes.webp`, a six-shape wooden
peg puzzle without lettering. The superseded alphabet render is retained as an
existing source asset and is no longer referenced by the catalogue.
Keep sample notices in the storefront and sample metadata on the listing.

## Departments

Match `categories-3d/tech.webp`: compact, polished 3D product compositions with
royal blue/navy, teal and green accents, dimensional geometry, bevelled edges,
soft upper-left highlights and natural occlusion shadows. Keep the full product
cluster visible and readable at 112 pixels. Use genuine transparent backgrounds;
do not add a white tile, checkerboard, pedestal, caption or border.

Export square 256 × 256 transparent WebP files under 80 KB into
`categories-3d/<department-id>.webp` and set `art3d: true` in `js/catalogue.js`.
Existing shared artwork may keep its string alias, such as `art3d: 'fashion'`.
Retain `icons/<department-id>.svg` for data-saver mode and fallback handling.

## Review

Inspect the generated results together and in the storefront. Check subjects,
lighting, depth, framing, backgrounds and consistent visual scale. Verify that
all images load, transparency survives export, and data-saver mode uses icons.
Flat vector illustrations, emoji and CSS drawings are unsuitable substitutes for
the primary product and department artwork. Banners and promotional collections
should follow their existing 3D reference artwork and responsive dimensions.

## Branding and private sources

Run `node scripts/royal.cjs` to build the icons and social preview from the approved Royal Signature WebP and crown SVGs in `assets/brand` for the shop. The full logo combines the silver crowned ZS monogram with the embossed ZED SUPPLY lettering; the browser tab icon uses the crown alone. The private studio exports the textured WebP. Run `node scripts/print-logo.cjs` for documents and charts, then `npm run brand:artwork` for watermarks. Change the method version before replacing a mark.

The WebP files listed in the branding manifest carry the silver crowned ZS monogram. Products and banners use light repeats and a corner mark. Department marks are clipped to their existing
alpha silhouette so transparent backgrounds remain transparent.

`scripts/brand-artwork.cjs` uses Sharp, as explicitly authorized by the owner for
exact watermark overlays. It records source/export hashes in
`assets/branding-manifest.json` and skips already branded exports. It refuses to
overwrite an export changed since review. Unmarked originals are retained only in
git-ignored `Business/brand-assets/artwork-originals/` as intentional private source
assets. Never publish that directory. Existing repository history is unaffected.

For future artwork: create and review the 3D source with imagegen, apply the branding
command, verify the exported files and their references, then run the artwork tests.
Visible branding can be removed or altered; it provides identification and a reuse
deterrent, not an irrevocable technical or legal guarantee.
