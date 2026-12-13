# Plumb

For local neural materials and GPU cutaway renders see [Ultra setup](ultra/README.md).

Photograph your room. String agents search the furniture stores you shop against your style, colors, budget and ZIP. Place true-to-size 3D pieces in the photo, watch the budget on a tape measure, and have String place every order at once.

*Measure twice. Buy once.*

## Run it

```
npm install
npm run dev
```

Open http://localhost:5173. Use **Try the sample room** for a ready-fitted room, or upload or take a photo.

`npm run build` writes a static site to `dist/` (it uses relative paths, so it can be hosted anywhere).

## Room scan: four photos to a measured room model

Plumb assumes the room is a box and measures it. You stand near the middle and take one photo of each wall, turning right each time. Use the in-app camera, or upload up to eight photos (JPEG, PNG or HEIC) and say which wall each one shows.

On the device, for each photo:
1. **Depth.** Depth Anything V2 Small (27 MB) estimates relative depth.
2. **Surfaces and objects.** SegFormer-B4 trained on ADE20K (68 MB) labels every pixel: wall, floor, ceiling, window, door, shelf, desk, sofa, screen and so on. A person or blanket on a seat counts as part of the seat.
3. **Lens and tilt.** Straight lines in all the photos (shelf edges, mullions, door frames) are fitted to three room axes, which gives one lens angle for the whole scan, plus each photo's tilt, roll and how far it is turned off square. On the test room this read 87°, the iPhone 0.5× lens. The motion sensor's tilt wins when there is one.
4. **Room box.** Each wall's distance comes from where the floor meets it (the skirting line), which is pure geometry from phone height and tilt. The walls each photo sees are solved together with where each photo was taken from, in a robust least-squares fit, so one bad reading (an open doorway, a mirror) is discounted instead of dragging a camera across the room.
5. **Wall orthophotos.** Each facing wall is resampled into a straight-on image at 2 cm per pixel. Shelf boards, wall rails, floating desks, drawer units, books, the screen and window or partition bars are measured from that image.
6. **Scale.** Every length the scan measures scales with the phone height, so the scale comes from things of standard size. A desk top (73.5 cm), a kitchen worktop (91 cm), a door's frame top (about 2.10 m), a ceiling actually seen (about 2.55 m, a weak cue) and the phone height itself (default 1.5 m for uploads) are combined in log space, each weighted by how standard it is. A cue that disagrees with the rest is down-weighted. The toolbar says which cue set the scale.
   **Exact scale:** turn on Measure, click the two ends of anything you know (a wall, a door's width, a bed), and type its real length. The whole room rescales to match, which makes it 1:1 to the accuracy of that one measurement. Typing a phone height you measured does the same.
7. **Furniture.** Measured in 3D, clamped to real-world sizes, pushed back against a nearby wall and turned to face into the room. Pieces seen only at the photo's edge count for less.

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

Walls no photo measured are drawn faint and labelled as assumed. Furniture you buy renders in full color with schedule tags.

Checked against the four-photo test room (a study with shelving on three walls, a steel and glass partition and a window wall): the room comes out 6.2 × 4.9 m with a 3.05 m ceiling. Desk tops measure 73 to 75 cm, and all three shelving walls, the partition grid, the screen and the window wall land on the right walls. On the rendered sample room the lens reads 60°, which is correct. Known gaps: rugs the segmenter calls floor, roller shades, and small side tables. The prompt is `../PROMPT-POLY.md`. The camera needs https or localhost.

## Benchmark: real rooms

`src/dev/bench.js` cuts CC0 360° panoramas of 22 real rooms (Poly Haven, in `public/dev-scan/pano/`, left out of the build) into the 4-photo scan: a phone lens between 60° and 88°, a 7-15° downward tilt and a few degrees of hand-held yaw error per photo. Every view comes from one spot, so the lens, the tilt and the camera positions are known exactly. In the browser console:

```js
B = await import('/src/dev/bench.js')
await B.runAll()            // reads every room once (about a minute each), cached in IndexedDB
B.scoreAll()                // lens, tilt and yaw errors, camera drift, sizes, scale cues per room
await B.compare(B.solve(__bench.hotel_room.set))
```

Rooms with two independent rulers (desk and door, or door and ceiling) agree within 1-5% on most rooms, and the scale implied across different rooms points to one camera height, as it should.

## The flow

1. **Original room.** A fresh session opens the calibrated study with photo-derived textures and furnishings. Choose **Empty room** to clear the model, **Ultra empty room** for the Cycles reference, or upload your own photos.
2. **Room read.** Plumb runs k-means on the photo locally to get the wall color, floor tone, light level and warmth. The read pre-fills the color palette and tints the 3D lighting to match the photo.
3. **Fit floor.** Line the 50 cm grid up with your floor (camera height, tilt, lens) so pieces sit at true scale.
4. **Brief.** Room, style, colors, budget, delivery ZIP, stores. These are the constraints String searches against.
5. **Finds.** One String agent per store reports progress live. Design my room searches and stages a set around the main piece. It checks merchandise budget, style, color and finish, available space and door clearance. Alternate items stay in Finds.
6. **Room.** Drag a piece from Finds straight onto the floor where you want it, or use Place in room. Drag pieces on the floor. `R` / `Shift+R` rotates, the arrow keys nudge (`Shift` for bigger steps), `Delete` takes a piece out, `Esc` deselects, and the scroll wheel over the selected piece rotates it. Swap replaces a piece and keeps its spot. **Save image** downloads the furnished photo. **Empty room** shows the cleared shell. **Original room** brings the scanned furnishings back. **Resume layout** restores your placements.
7. **Schedule.** An FF&E schedule: tags (SO-01, LT-01 and so on), source, dimensions, cost, delivery and estimated tax.
8. **Checkout.** One order per store. String runs every checkout in parallel and returns a PO number for each.

Everything persists in localStorage, so a refresh loses nothing.

## Room lighting

All scans open under the same soft daylight. A detected window controls the direction where available. Adding a floor lamp, including the IKEA demo lamp, adds warm light that moves with the model. To switch the light off, remove the lamp from the room. Lamp output uses a nominal 900-lumen household bulb with different spread for drum, cone and globe shades.

For Blender Cycles renders, start the local service described in [Ultra setup](ultra/README.md). The Ultra action renders the current camera direction, visible furniture and placed lights. The static site runs the interactive lighting without the local service.

## Connecting String

All agent work goes through `src/lib/string.js`. Without configuration it runs in **demo mode**: the per-store agents are simulated against a bundled sample catalog (`src/lib/catalog.js`), and the UI says so.

Status, checked 12 Dec 2026: Pipedream's String (string.com) is listed as no longer available, and Pipedream Workflows, which String agents ran on, are disabled. The adapter follows the Pipedream HTTP-trigger contract (JSON POST, CORS open, response via `$.respond()`, optional Bearer token), so any agent behind an HTTP endpoint that speaks the format below can drive Plumb.

To use a live agent, point Plumb at its HTTP endpoint:

```
VITE_STRING_ENDPOINT=https://your-string-agent-trigger npm run dev
```

Plumb POSTs JSON:

| Task | Request | Expected response |
|---|---|---|
| Search | `{ task: "furniture_search", brief: { room, styles[], colors[], budget, zip, stores[] } }` | `{ listings: [{ store, name, kind, price, color, dims: {w,d,h} (cm), url, styles? }] }` |
| Checkout | `{ task: "furniture_checkout", orders: [{ store, lines[], total }], details: { name, street, unit, city, state, zip, email } }` | `{ orders: [{ store, po, status }] }` |

`kind` is one of: sofa, armchair, coffee, side, rug, floorlamp, shelf, plant, media, bed, nightstand, dresser, mirror, desk, chair, dtable, pouf. Search with a measured room includes an optional design brief with room dimensions and finishes. The agent may return `showroom.urls` with the URLs it recommends from its own listings. The layout still validates dimensions, style and cost locally. The site discards listings that lack a usable HTTPS product URL, a positive price or dimensions.

## Notes

- Sample listings are illustrative. The store names are real retailers, but the products and prices are not live.
- No real card is collected. Checkout uses a clearly labelled demo card.
- Listings may provide an HTTPS, CORS-enabled `modelUrl` for the exact product variant in GLB format. A dimensioned procedural model appears when a listing has no GLB or the asset fails to load. Design budgets cover merchandise before delivery and tax.
- The design rules (palette, type, spacing, motion) are written at the top of `src/styles.css`. The original build prompt is in `../PROMPT.md`.
