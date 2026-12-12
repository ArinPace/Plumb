# Plumb

Plumb helps someone furnishing a first apartment choose a room layout they can afford and take the exact pieces to a retailer. The browser handles the room scan and 3D workspace. Netlify Functions handle account access, optional AI edits, product discovery and supervised retailer carts.

## Demo

1. Use **Try a home office**. This starts with a 5.4 × 4.3 m example, a $900 cap, and three Nathan James items. Change the layout or drag a piece. Use **Compare** to see what changed.
2. Open **Review carts**. Guests can load the pieces at the retailer using a direct link. Signed-in shoppers can choose **Add all to retailer carts** for a fresh price and stock check in a temporary String browser. Check the returned item status. Only the retailer can take an order.
3. For a custom room, continue with Google or email. Choose a room and search 44 furniture types. Set each quantity and size independently. For a bedroom, try two Twin beds, a wardrobe and a desk. Choose a style, then upload four room photos, one per wall, or capture the four views with your camera. **Add a floor plan** is optional during photo review, reconstruction or later in the room. It looks up public plans from a street address. Confirmed dimensions constrain the same photo reconstruction, which keeps its cameras, surfaces and openings. For 5 University Place, New York, NY 10003, select a Weinstein Hall tower and floor. Attach the unscaled diagram as a visual reference. The photos still determine the room size. You can also enter measurements or take one photo of each wall in clockwise order. **Test a four-photo scan** uses rendered images. Mobile cameras require HTTPS or localhost.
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

## Bilt staging

The **Bilt agent card** is an interactive pitch. Its limit controls the current cart review. The points and proposed AI-provider match are illustrations. No credit line, reward, partnership, or discount is issued. Plumb never submits a payment.

The [Bilt Cart SDK](https://developers.bilt.com/docs/#cart-sdk) opens an existing partner check. Configure `BILT_CLIENT_ID`, `BILT_CLIENT_SECRET`, `BILT_LOOKUP_URL` and `BILT_WEBHOOK_PUBLIC_KEY` for a Bilt-approved staging merchant. Register `/api/bilt/webhook`. The web app creates the staging session, cancels it and discards the mobile handoff token. A retail product URL cannot resolve a Bilt check.

The [hosted Checkout SDK](https://developers.bilt.com/docs/#checkout-sdk) accepts a priced list. Configure a staging client with self-contained hosted checkout capability, `BILT_CHECKOUT_CLIENT_ID`, `BILT_CHECKOUT_CLIENT_SECRET` and `BILT_CHECKOUT_WEBHOOK_PUBLIC_KEY`. Register `/api/bilt/hosted-webhook` and the site as a return destination. The **Bilt sandbox** appears only for configured flows. Web checkout requires saved product IDs and unchanged snapshot prices. Bilt receives merchandise amounts only. Use test cards only. Verified Ed25519 events are deduplicated and stored separately from retail carts. Neither flow fulfills an order.

## Accuracy and privacy

The workspace distinguishes example rooms, user measurements, quoted listing dimensions, image estimates and room-type estimates. Each reconstruction uses a rectangular footprint. Depth Anything V2 Small and SegFormer-B4 run locally using ONNX Runtime. The first scan downloads roughly 95 MB of weights plus WebAssembly. Verify a known length with **Measure** before relying on the result. String retrieves NYU Housing’s public directory, which the server caches without shopper addresses. The official public API supplies a fallback when the String service is unavailable. Other addresses go to String for listing discovery. Plumb checks the address and room label before using quoted dimensions. If a listing gives measurements for multiple named bedrooms, choose the one to furnish. If an eligible diagram has printed dimensions, the optional AI reader may transcribe them as estimates. Project saves exclude the search address and listing URL.

Photo analysis happens on device. The active project is cached in session storage. Explicitly saving a room may upload the photos to your private account. Large projects omit the original images. Delete saved projects in My rooms. Catalog images can load from the retailer. Dimensions drive procedural furniture models unless an approved, self-contained GLB is supplied. Renderings are approximations.

The saved catalog contains 165 retailer listings, including 97 IKEA products rechecked on December 12, 2026. Size-specific results require evidence for that SKU. An unavailable size appears as a missing piece. Live search checks retailer pages again. Store prices and availability can change. Tax and shipping are estimates. Strict delivery rejects products missing a matching ZIP and dated quote. Always check the retailer before paying. The setup uses room photography and room-specific style illustrations. The software renderer draws the furnished scene when WebGL is unavailable or its context is lost.

## Checks

```sh
npm run build
CHROMIUM_PATH=/path/to/chromium npm test
CHROMIUM_PATH=/path/to/chromium npm run smoke
PLUMB_TEST_URL=https://plumb-0zde.netlify.app CHROMIUM_PATH=/path/to/chromium npm run smoke
```

The suite covers private storage, checkout failures, retail parsing, layout constraints, watchlist races and signed staging webhooks. Browser tests use local retailer fixtures. The smoke test exercises room setup, two Twin beds, substitutions, shopping lists, orbit, drag, measure, compare, image export, WebGL context loss and software drawing at phone, tablet and desktop widths. For the signed-in NYU lookup, save and reopen check, run against a loopback server with `PLUMB_LOCAL_AUTH=1` and saved catalog mode. Set `PLUMB_SCREENSHOTS` to a directory to keep visual evidence. On macOS, `PLUMB_BROWSER_PYTHON` can point to a local Python with the Browser Use dependencies pinned in `scripts/build-browser.sh` to run the native browser-driver fixture.
