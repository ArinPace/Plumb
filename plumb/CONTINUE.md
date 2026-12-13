# Plumb engineering handoff

The application lives in `plumb/` on `codex/plumb-studio`. Use the existing Netlify project `plumb-0zde`. The root `netlify.toml` runs the Linux Python packaging step and Vite, bundles the API function and schedules price checks. The README includes local setup, authentication, tests, credential names and Bilt staging requirements. [Production](https://plumb-0zde.netlify.app) · [Prior handoff at 7d53a26](https://github.com/ArinPace/Plumb/blob/7d53a26/plumb/CONTINUE.md)

Deployment credits have been restored. The application remains on the existing plumb-0zde project; publish combined releases to conserve credits.

The user requested fewer deployments to conserve credits. Batch changes, test locally and add `[skip netlify]` to development commits pushed to GitHub. Publish a consolidated release when requested.

## Furniture and 3D

- The guided picker starts empty and exposes all 44 types inline in every room. Leaving it empty enables automatic furniture selection at generation time. The signed /api/furnish route uses the model to choose categories from room size, budget and theme, with shared room/theme rules as a fallback. The regular product and layout solvers enforce real listings, sizes and costs. Automatic mode persists across saved rooms and theme changes. Manual edits to furniture types, sizes or quantities turn off automatic replacement. Exact sizes and counts requested in the theme persist as constraints. Explicit selections bypass the automatic chooser. New additions start at one and each has an independent quantity. Beds support six named mattress sizes. Desks, sofas, rugs and several other types have dimension ranges. The saved collection has 165 products. All 97 additions were re-read from public IKEA pages. Four regular Twin frames retain their eight-digit article numbers. Stock, prices and delivery quotes can change.
- The shared size rules live in `src/lib/sizes.js`. They run during discovery, saved-product ranking, generation, revisions, exchanges and cart preparation. An exact bed-size match needs an unambiguous variant label. The solver reports missing pieces. Live calls are batched by store and category. Live failures can fall back to saved listings at the shopper’s request.
- `Stage.jsx` uses Three.js, retries WebGL and can switch to a depth-buffered software renderer. Furniture footprints use retailer dimensions. The procedural models distinguish twin and larger beds and provide geometry for the expanded furniture picker. Approved retailer GLBs can load on the WebGL path when an exact product supplies one. Plan view looks straight down. The optional 10 cm Snap grid shares world coordinates with pointer drags, keyboard moves and new furniture placements. Its state is stored with each project.
- The room workspace opens directly onto 3D, with dimensions and their source in a small caption.
- Run `npm test`, `npm run build` and `npm run smoke` from this directory. Use `CHROMIUM_PATH` for local Chrome. Browser tests cover software rendering with WebGL disabled, context loss, two Twins and their shopping list, editing and snapping. A local signed-in browser also verified saving and reopening the NYU estimated bedroom with both Twin beds.

Target is the fifth live search retailer. Its parser selects exact TCIN metadata and refuses unrelated prices and missing dimensions. Unpriced public discoveries appear as review links. Target carts use product links. The room-input step exposes photos, camera and floor-plan assistance. The manual dimensions, example dimensions and synthetic scan links have been removed.

## Design references

The mood step and the studio brief share a visual search editor with room-specific photo examples, a short design conversation and a saved mood board. Public Pinterest board imports extract readable public pins through String. The optional read-only OAuth integration lives in server/pinterest.mjs and needs an approved Pinterest app with the credentials and callback described in README.md. The OAuth state is bound to the signed-in user, tokens use encrypted HttpOnly cookies, and sessions expire within one hour. Live OAuth is blocked until credentials are supplied. Signed-in shoppers can search public design images with String or paste a full Pinterest link, a pin.it link or a supported design article. A reference retains its publisher, source URL and available preview. The design agent receives the idea and attached evidence. Its bounded palette, style and retail terms influence live candidate discovery, saved ranking and layout selection. Missing model credentials or a failed model request use a labeled local interpretation.

## Public floor plans

- `server/floorplans.mjs` uses String to retrieve and cache NYU Housing’s official directory, with the public API as a fallback. It also uses String to search and read approved public listing pages. Room-specific numbers need an address match and quoted dimensions. A ZIP, unit or room conflict prevents automatic reuse. If multiple units match, the shopper can narrow the search. When an approved image shows printed dimensions, the optional AI reader can offer an image-derived estimate. A lookup can be canceled.
- 5 University Place, New York, NY 10003 resolves to Weinstein Hall. NYU publishes 16 East/West floor diagrams. A tower and floor or a recognized room code can select one. The images lack a reliable scale. The primary flow starts with four wall photos. Upload review shows which walls are missing. An optional plan can attach before, during or after the photo scan. Quoted room dimensions constrain the photo solver’s wall intervals. An unscaled plan remains a visual reference. Source links stay in memory, while the saved room retains its photos and the dimensional provenance. The room snapshot retains dimensional provenance and excludes the search address and diagram URL. [NYU floor-plan viewer](https://aws.housing.nyu.edu/floorplans)
- The address, ambiguous-unit, quoted room dimension, image transcription and provider-failure paths have deterministic tests. The official NYC dorm lookup was also exercised live. Ordinary apartment coverage varies with which exact listings a publisher makes available.

## Carts and Bilt

- Nathan James uses Browser Use over String CDP to load the Shopify variant permalink and verify its basket JSON. The existing String HTTPS browser controls are a startup fallback. A direct link remains available when String cannot verify a temporary basket. IKEA, Article and Wayfair use the open-source Browser Use driver with String CDP. A local Browser Use checkout against the public IKEA basket verified two NEIDEN Twin frames, article 00395252, at $59 each. One Article run verified one Kacey white oak desk, SKU 29849, at $699. Article was intermittent on repeat attempts. Wayfair presented a human-verification checkpoint in a public browser.
- Plumb checks the product page and the actual basket before marking a store ready. A price change, quantity mismatch, unidentified variant, missing item or blocked session leads to incomplete status and retailer links. Avoid replaying a session after an add action. Testing ends at the basket. Hosted session and takeover links belong in the browser only.
- The single Checkout with Bilt option is disabled with Coming soon until hosted partner credentials are supplied. Hosted staging needs self-contained checkout capability, a registered return destination and a signed webhook. Endpoint fixtures cover the priced cart and webhook flow. Retailer cart preparation is independent. [Bilt Checkout SDK](https://developers.bilt.com/docs/#checkout-sdk)

## Third-party rendering and artwork integration

The studio branch includes main's new room.io wordmark assets, self-contained sofa loading SVG, scan-derived floor/wall textures, detailed architectural geometry, window glass, procedural exterior and WebGL ambient occlusion. The existing Inlay browser title and textual branding remain. Official IKEA GLBs use the constrained server model proxy and locally shipped Draco decoder. Missing models keep procedural geometry. Software rendering skips GPU reflection generation, ambient occlusion, and the stencil-dependent exterior/glass so the cutaway remains usable without WebGL. Snap, comparison, four-wall coverage and attached floor-plan constraints are preserved. The optional calibrated Study 01 profile must be explicitly selected for its matching four photos. The Ultra Blender service is local-only and is not a Netlify-hosted renderer.

The budget step keeps furniture selection in an optional disclosure; the workspace brief still exposes the full picker. Clear removes both placed furniture and inferred room furniture. Supplemental model checks: `node scripts/test-surfaces.mjs` and `node scripts/test-study.mjs`.

## Real Bilt / Netlify Server release (December 13)

Netlify Server now owns inspiration/plans/furnish/revise/member routes; studio
Function uses explicit paths to avoid shadowing it. Node 24 is required. Existing
String Browser Use packaging and retailer cart behavior are preserved. Bilt
hosted checkout uses supplied staging credentials, server-authoritative collection
prices or user-bound signed discovery quotes, owner-bound persisted sessions and
GET reconciliation against Bilt. The prototype fallback was removed. Credentials
are private environment variables, never frontend code. No actual retailer order
or real payment occurs. The optional Member MCP uses the official production
OAuth endpoint, registered localhost callback and `npm run bilt:connect`; the user
must consent with their own Bilt account. Tokens are AES-GCM encrypted in Blobs;
only points/offer reads are allowed. See README for setup and external limitations.
