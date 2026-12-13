# Inlay

Inlay helps someone furnishing a first apartment choose a room layout they can afford and take the exact pieces to a retailer. The browser handles the room scan and 3D workspace. Netlify Functions handle account access, optional AI edits, product discovery and supervised retailer carts.

For local neural materials and GPU cutaway renders see [Ultra setup](ultra/README.md).

## Demo

1. Use **Try a home office**. This starts with a 5.4 × 4.3 m example, a $900 cap, and three Nathan James items. Drag a piece or turn on **Snap** for a 10 cm floor grid. Arrow keys move the selected piece one increment, and Shift moves it five. Use **Compare** to see what changed.
2. Open **Review carts**. Guests can load the pieces at the retailer using a direct link. Signed-in shoppers can choose **Add all to retailer carts** for a fresh price and stock check in a temporary String browser. Check the returned item status. Only the retailer can take an order.
3. For a custom room, continue with Google or email. Furniture selection is optional. Leave the list empty for Plumb to choose pieces after reading your theme and room details, or add any of the 44 searchable furniture types. Manual choices keep their sizes and quantities. Set each quantity and size independently. For a bedroom, try two Twin beds, a wardrobe and a desk. Choose a preset or describe a look in **Design inspiration**. A signed-in shopper can search Pinterest, Dezeen, Architectural Digest and Apartment Therapy through String, paste a public design link and attach up to four references. Plumb uses the interpreted colors, finishes and motifs when selecting real furniture. Then upload four room photos, one per wall, or capture the four views with your camera. **Add a floor plan** is optional during photo review, reconstruction or later in the room. It looks up public plans from a street address. Confirmed dimensions constrain the same photo reconstruction, which keeps its cameras, surfaces and openings. For 5 University Place, New York, NY 10003, select a Weinstein Hall tower and floor. Attach the unscaled diagram as a visual reference. The photos still determine the room size. Take one photo of each wall in clockwise order. Mobile cameras require HTTPS or localhost.
4. In **Designs**, try “Keep the sofa and spend $200 less”. **My rooms** saves snapshots, and **Shopping list** can track up to six products for 30 days.

## Local development

Use Node 22.12+ or 24. Run from the repository root.

```sh
cd plumb
npm ci
cp .env.example .env.local
npm run dev
```

In `.env.local`, enable `PLUMB_LOCAL_AUTH=1` to show a test code on HTTP localhost. Supply a private `STRING_API_KEY` for live requests. The deployment's existing `STRING_KEY` is also supported. Restart Vite after changes. Never use a VITE-prefixed variable for credentials. Development data lives under the local user's home folder. Both the Vite dev server and preview bind their API to loopback hosts. Without credentials you can still design from saved products.

## Deploy

The root `netlify.toml` builds from `plumb`, publishes `dist`, bundles the API at `/api/*` and runs a scheduled price check at minute 17 each hour. The production site is [plumb-0zde.netlify.app](https://plumb-0zde.netlify.app). The development and release branch is `codex/plumb-studio`. Use the Netlify Linux build so the function includes its Python runtime.

- Enable Netlify Identity, the Google provider, email registration, and email confirmation. The deployed app verifies the Netlify user on each private request. Netlify Blobs stores snapshots, saved price lists and request counters. To use email codes instead, provide a random `PLUMB_AUTH_SECRET` of at least 32 characters, `RESEND_API_KEY`, and a verified `PLUMB_EMAIL_FROM` in the Functions environment. The two methods keep separate accounts.
- Set `STRING_API_KEY` or `STRING_KEY` for Functions. The server restricts product destinations, verifies variants and limits requests per user. All four retailer flows use open-source Browser Use over String CDP on Netlify. Nathan James checks its variant permalink and basket JSON. If the native driver cannot start, it can use String HTTPS browser controls. The build packages Python with the browser driver. Locally, run `bash scripts/build-browser.sh` on Linux and set `PLUMB_CART_TRANSPORT=browser-use` to exercise it. Playwright can take over when the driver fails to start. After a cart action starts Plumb avoids replaying it. Choose `PLUMB_CART_TRANSPORT=http` for HTTPS instead. Retailers can block automated access. An unverified cart stays marked incomplete. Avoid signing in, entering personal information or paying inside a remote view.
- The optional AI editor uses `OPENAI_API_KEY`, `OPENAI_BASE_URL` and `PLUMB_MODEL` from the server environment or Netlify AI Gateway. It interprets edits only. A local parser handles common requests and the layout solver checks products, budget and space. No model is allowed to set a product price or order an item.
- Check `/api/status` after a deploy. It reports enabled capabilities without credentials. Redeploy after changing environment variables. Protect your project secrets and monitor credit use.
- The scheduler checks at most two due watchlists per invocation. Each list is eligible once a day. The results are shown in the app. No background orders or emails are sent by the watchlist.

## Bilt Checkout

**Review carts** includes Bilt Checkout. The single **Checkout with Bilt** button shows **Coming soon** until hosted staging credentials are configured. Retailer cart preparation works independently.

The model is low-poly and architectural:
- shelving systems with their measured boards, rails, desks and drawers;
- glazing with the bars where the photo has them; a plain door stays a door;
- simple parametric stand-ins for sofas, armchairs, tables, plants and lamps;
- scan-derived wall and floor materials where enough uncovered surface is visible.

### Realism in the browser view

- **Glass** is physically based (`MeshPhysicalMaterial` with transmission, IOR 1.52 and a faint green body tint). Each light is a glass unit with its dark spacer bar visible inside the frame.
- **Outside the window** (`src/lib/exterior.js`) is a street one storey down: pavements and curbs, lane markings, street trees and lamps. Across the road are building fronts in brick, stone or render, with recessed windows, sills, string courses, cornices, shop fronts and rooftop tanks. A hazier skyline and a sky dome sit behind them. It draws only through window panes (stencil), so the cutaway model stays a clean object, and it casts no shadow into the room. It is deterministic per room. Study 01 keeps its photographed view.
- **Architectural detail:**
  - frames and sills have softened edges that catch light;
  - windows have a sash, glazing beads, a lever handle, an interior sill board and a sloped outer sill;
  - steel glazing uses T-section bars on both faces of the glass, and its door leaf has a bar pull on standoffs and a threshold;
  - doors have recessed panels, an architrave, reveal linings, hinges and a lever on a rose;
  - walls get a profiled skirting, sockets every 2.4 m and a light switch beside each door.
- **Light:** the Room view renders through ambient occlusion (GTAO) with soft shadows. While you drag it renders without AO, and it settles to full quality when you let go.

### Photo textures

After a scan, use **Room → Clear furniture** to inspect the shell. Toggle **Photo textures** to compare the finishes with the original shading. Hover over that button to see which photos supplied samples. It appears when at least one surface can be sampled.

The upload path keeps a temporary copy of up to 2560 pixels on its long side for texture sampling. Geometry inference still uses the smaller copy. Camera captures and rescans after a reload use the available smaller image. The local vision worker supplies class masks. `src/lib/surfaces.js` projects candidate squares onto those masks and rejects boundaries, large brightness changes and clipped pixels. It penalizes strong edges on walls. Each selected patch becomes a 256-pixel tile with approximate lighting removal. Three.js uses the tile for color and bump, with a roughness map estimated from local brightness. The renderer repeats one sample per surface type, uses nominal 15 cm boards on wood-like floors, and estimates daylight direction from a large window or glazed opening. Glass and metal use parameterized materials. No live String endpoint or external rendering service is needed for room generation.

A missing sample falls back to the old material independently per surface. Mislabelled rugs, strong reflections, patterned walls and occlusion can still cause false repeats. The result is an editable estimate, with no guarantee of exact dimensions or physical material properties.

Run `node scripts/test-surfaces.mjs` to exercise mask filtering, perspective projection, material application and GPU resource cleanup. For a production smoke test use `npm run build` followed by `npm run preview`. Serve the entire dist folder, including models and ort, over HTTP on localhost or HTTPS.

To enable hosted test checkout for a signed-in shopper, configure a staging client with self-contained hosted checkout capability, `BILT_CHECKOUT_CLIENT_ID`, `BILT_CHECKOUT_CLIENT_SECRET` and `BILT_CHECKOUT_WEBHOOK_PUBLIC_KEY`. Register `/api/bilt/hosted-webhook` and the site as a return destination. The server builds the checkout from saved product IDs, quantities and matching merchandise prices. Bilt receives merchandise amounts only. Verified Ed25519 events are deduplicated. Plumb does not fulfill orders or submit a payment. [Bilt hosted Checkout SDK](https://developers.bilt.com/docs/#checkout-sdk)

## Accuracy and privacy

String searches public design images and reads public pin or article metadata for pasted links. The configured model interprets the shopper’s design text, reference titles and supported images through the server. When the model is unavailable, the brief labels the local keyword and palette interpretation. Design references and the shopper’s idea are part of the saved project.

The workspace distinguishes example rooms, user measurements, quoted listing dimensions, image estimates and room-type estimates. Each reconstruction uses a rectangular footprint. Depth Anything V2 Small and SegFormer-B4 run locally using ONNX Runtime. The first scan downloads roughly 95 MB of weights plus WebAssembly. Photo reconstruction dimensions are estimates. An attached floor plan can supply quoted room dimensions. String retrieves NYU Housing’s public directory, which the server caches without shopper addresses. The official public API supplies a fallback when the String service is unavailable. Other addresses go to String for listing discovery. Plumb checks the address and room label before using quoted dimensions. If a listing gives measurements for multiple named bedrooms, choose the one to furnish. If an eligible diagram has printed dimensions, the optional AI reader may transcribe them as estimates. Project saves exclude the search address and listing URL.

Photo analysis happens on device. The active project is cached in session storage. Explicitly saving a room may upload the photos to your private account. Large projects omit the original images. Delete saved projects in My rooms. Catalog images can load from the retailer. Dimensions drive procedural furniture models unless an approved, self-contained GLB is supplied. Renderings are approximations.

Target is available through live String search. A Target listing needs its exact TCIN, price and assembled dimensions to enter a generated design. Listings with unavailable prices appear as links to review at Target. Target purchases use the retailer’s product pages.

The saved catalog contains 165 retailer listings, including 97 IKEA products rechecked on December 12, 2026. Size-specific results require evidence for that SKU. An unavailable size appears as a missing piece. Live search checks retailer pages again. Store prices and availability can change. Tax and shipping are estimates. Strict delivery rejects products missing a matching ZIP and dated quote. Always check the retailer before paying. The setup uses room photography and room-specific style illustrations. The software renderer draws the furnished scene when WebGL is unavailable or its context is lost.

## Checks

```sh
npm run build
CHROMIUM_PATH=/path/to/chromium npm test
CHROMIUM_PATH=/path/to/chromium npm run smoke
PLUMB_TEST_URL=https://plumb-0zde.netlify.app CHROMIUM_PATH=/path/to/chromium npm run smoke
```

The suite covers private storage, checkout failures, retail parsing, layout constraints, watchlist races and signed staging webhooks. Browser tests use local retailer fixtures. The smoke test exercises room setup, two Twin beds, substitutions, shopping lists, orbit, drag, snapping, compare, WebGL context loss and software drawing at phone, tablet and desktop widths. For the signed-in NYU lookup, save and reopen check, run against a loopback server with `PLUMB_LOCAL_AUTH=1` and saved catalog mode. Set `PLUMB_SCREENSHOTS` to a directory to keep visual evidence. On macOS, `PLUMB_BROWSER_PYTHON` can point to a local Python with the Browser Use dependencies pinned in `scripts/build-browser.sh` to run the native browser-driver fixture.


## Visual mood search and Pinterest

The mood step starts with a search field and photographic examples for the selected room. **Talk to Plumb** keeps a short design conversation and applies its direction to furniture matching. The attached mood board is saved with the room.

Public Pinterest board links are read through String. Only readable public pins appear. Account connection uses Pinterest OAuth with `boards:read,pins:read`. Configure `PINTEREST_CLIENT_ID` and `PINTEREST_CLIENT_SECRET` in Netlify and register `https://plumb-0zde.netlify.app/api/pinterest/callback` in the approved Pinterest app. Until configured, the UI explains account setup and offers public-board import. The access token stays in an encrypted, HttpOnly cookie bound to the Plumb user and expires within one hour. Account connection needs reauthorization afterward. [Pinterest authentication documentation](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/)

## Simulated checkout confirmations

After the simulated Bilt purchase, Done opens `#order-confirmation` with the retailer breakdown, estimated total and illustrative points. This is a preview receipt, not proof of payment or a retailer order. The receipt survives a tab refresh without resending email. A signed-in user can receive a plaintext confirmation through Resend when `RESEND_API_KEY` and a verified `PLUMB_EMAIL_FROM` are configured server-side. The recipient comes only from the authenticated account; the request cannot choose an email address. The endpoint rate limits requests and uses a user-scoped Resend idempotency key. Test card fields are never submitted or saved. Missing credentials and failed provider calls are shown honestly on the confirmation page.

Run `CHROMIUM_PATH=/path/to/chromium node scripts/smoke-order-confirmation.mjs` against local Vite for the fixture account/email flow. It does not send an actual email.

## Live Bilt and Netlify Server integration

Node 24 is required for deployment. `netlify/server/index.mjs` handles inspiration,
public floor plans, automatic furnishing, revisions and Bilt Member requests on
Netlify Server. `/api/agent/status` reports its instance and request counter;
responses include `X-Inlay-Runtime: netlify-server`. Account and retailer-cart
functions remain Netlify Functions. The existing Linux Browser Use packaging stays
in the build.

Bilt hosted checkout now uses the real **staging** partner API. Configure
`BILT_CHECKOUT_CLIENT_ID`, `BILT_CHECKOUT_CLIENT_SECRET` and a stable random
`BILT_SESSION_SECRET` (32+ characters) in the Functions environment. The backend
prices collection items itself and signs user-bound, expiring quotes for live
products. Quantities survive checkout. Return redirects are checked against the
provider's authenticated session-status API; a redirect alone never confirms
payment. Furniture subtotal excludes retailer tax and delivery. Staging does not
move real funds or place retailer orders. The webhook remains unavailable unless
`BILT_CHECKOUT_WEBHOOK_PUBLIC_KEY` is separately supplied; authenticated status
reconciliation works independently.

The optional Member MCP connection uses `https://mcp.bilt.com/mcp` with the public
`hackathon-connector` OAuth client. The supplied client only registers loopback
callbacks. Run `npm run bilt:connect` locally, then select **Connect Bilt** in
Review carts and sign in to your own Bilt account. PKCE, short-lived pairing and
a same-account finish step bind consent to the signed-in Inlay account. Tokens
stay encrypted in private Netlify Blobs. The application only invokes advertised
read tools for points balance and offers. It does not book, transfer points,
change cards or initiate production payments. Public deployment alone cannot
replace the registered loopback companion; a permanent public callback requires
Bilt to register an application OAuth client.

The old illustrative Bilt checkout is no longer used by the checkout button.
Real staging results do not manufacture earned points or email delivery.
