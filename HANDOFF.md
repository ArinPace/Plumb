# Plumb studio

See [the current guide](plumb/README.md) for deployment, email sign-in, the live catalog and checkout behavior. The original engineering notes below describe the earlier prototype. In the current app, shoppers review retailer carts themselves. Plumb never places an order.

---

# Original prototype notes

Plumb is our String hackathon entry. You photograph a room, and it builds a true-scale low-poly model of the room. It then finds furniture across stores that fits your brief and budget, lets you place it in the model, and checks out one order per store through String.

## Run it

You need Node 18 or newer.

```
cd plumb
npm install
npm run dev
```

Open http://localhost:5173. Use Chrome or Edge on a laptop; the vision models run in the browser on WASM. The first scan loads about 95 MB of models from `public/models/`, and after that they are cached. A 4-photo scan takes roughly a minute. The in-app camera needs https or localhost.

`npm run build` writes `dist/`; `npm run preview` serves it.

## What's in the box

| Path | What it is |
|---|---|
| `plumb/` | The app: Vite 5, React 18, three.js, transformers.js |
| `plumb/README.md` | How the app and the room scan work, and the String adapter contract |
| `plumb/public/models/` | Depth Anything V2 Small and SegFormer-B4 (ADE20K), quantized ONNX, served locally |
| `plumb/public/ort/` | onnxruntime-web WASM files |
| `plumb/public/dev-scan/1-4.jpg` | The 4 test photos of a real study room (iPhone 0.5×). In the handoff zip only, not on GitHub (they're private): copy them here to use `viz.js`. The build leaves them out. |
| `plumb/src/dev/viz.js` | Dev-only tuning helpers for the 4 test photos (not imported by the app) |
| `plumb/src/dev/bench.js` | Dev-only benchmark: 22 real rooms cut from CC0 360° panoramas |
| `plumb/public/dev-scan/pano/` | The 22 Poly Haven panoramas (CC0, 4096×2048). The build leaves them out. |
| `plumb/scripts/export-room.mjs` | Exports a random sample room as `.glb`: `node scripts/export-room.mjs out.glb 4217` |
| `PROMPT.md` | Original build prompt for the app |
| `PROMPT-ROOM.md` | Prompt for the guided 4-photo box-room scan |
| `PROMPT-POLY.md` | Prompt for the 1:1 poly reconstruction, with acceptance checks. Read this before touching `scan.js`. |
| `PROMPT-3D.md` | Older single-photo depth prompt (superseded, kept for history) |
| `Plumb sample room.glb` | A random room exported as glTF, for showing off |

## Where the code lives

- `src/App.jsx`: app state, the build pipeline (`readShot`, `solve`, `runBuild`) and the views.
- `src/lib/scan.js`: the room solver.
  - `analyzeScan`: per-photo analysis, lens and tilt, and auto scale from desk height.
  - `analyzeShot`: walls, floor and objects from depth plus segmentation.
  - `solveBox`: joint least squares for the room box and each camera position.
  - `fuseRoom`: merges everything into one room.
  - `wallOrtho` and `measureWall`: a straight-on 2 cm image of each facing wall, read for shelves, rails, desks, drawers, books, the TV and glazing bars.
  - `wallSystems`: puts those measurements onto room walls.
- `src/lib/vp.js`: line-segment detector and vanishing-point lens calibration across all photos.
- `src/lib/roommodel.js`: builds the low-poly three.js model (walls with holes, shelving systems, glazing, furniture stand-ins).
- `src/lib/depth.worker.js`, `depth.js`: the model worker.
- `src/components/Stage.jsx`: the 3D view and the photo view; `Scan.jsx`: camera capture and upload review.
- `src/lib/string.js`: the String adapter. It runs in demo mode against `catalog.js`. Pipedream's String was shut down in Dec 2026; see the README for the HTTP contract if a live agent turns up.

## Tuning loop for the room scan

With `npm run dev` running, open the browser console on the app and run:

```js
V = await import('/src/dev/viz.js')
R = await V.raws()            // models on the 4 test photos, cached in IndexedDB
res = V.solve(R, 60, 1.5)     // full solve
await V.compare(res)          // photo vs. render for each camera, plus perspective and plan views
V.summary(res)
```

Edit `scan.js` and reload, then run it again. `V.raws()` is cached, so only the solve reruns, which takes a second or two.

## Benchmark on 22 real rooms

`src/dev/bench.js` turns each panorama into a 4-photo scan with a known phone lens (60-88°), tilt and hand-held yaw error, all from one spot. In the console:

```js
B = await import('/src/dev/bench.js')
await B.runAll()           // about a minute per room the first time, then cached
B.scoreAll()               // per room: lens, tilt, yaw error, camera drift, size, scale cues
await B.compare(B.solve(__bench.lebombo.set))
```

Last run:
- **Lens:** within 4° in 20 of 22 rooms.
- **Tilt and yaw:** right in 19.
- **Camera drift:** under 0.3 m in most rooms.
- **Scale rulers agree:** where a room has two independent rulers, they agree within 1-5% (lounge: desk and door within 1%; empty rooms: door and ceiling within 3%).

Failures to look at:
- `old_room` reads its lens at 102°.
- `pine_attic` has a sloped ceiling and breaks the box model.
- `kiara_interior` is open-plan and isn't a box.
- `lythwood_lounge` duplicates sofas.

## Scale (the priority)

Photos alone carry no absolute size, so automatic scale is an estimate. It fuses a desk top (73.5 cm), a kitchen worktop (91 cm), a door's frame top (about 2.10 m), a ceiling actually seen, and the phone height. Each is weighted by how standard the thing is, and cues that imply a phone held below 1.15 m or above 1.85 m are discounted. The toolbar says where the scale came from.

**Set exact scale** makes any room 1:1: measure two points on something of known length and type its real length. Everything rescales by real/measured, and that was tested to be exact. Keep this path prominent.

## Where it stands (12 Dec 2026)

Results on the test photos:
- **Room:** 6.24 × 4.88 m with a 3.05 m ceiling. Desk tops measure 0.73 to 0.75 m, which confirms the scale.
- **Lens:** solved at 87° from straight lines (the 0.5× lens). Camera height is solved at 1.60 m.
- **Walls:** all three shelving walls have their boards, rails, desks and books. The steel partition has 7 mullions, 3 transoms and the door. The screen sits over the drawers. The window wall shows its bar grid.
- **Furniture:** the sofa by the window wall, the lounge chairs and the coffee table.

New in the app:
- Drag a piece from Finds onto the floor to place it there.
- **Clear furniture** empties the scanned room but keeps walls, windows, doors and curtains; **Restore furniture** puts it back.
- Books, lamps, plants, poufs and wall art are no longer detected or drawn.

Known gaps, roughly in priority order:
1. **Rug.** The cream grid rug is labelled floor. Splitting floor pixels by brightness keeps picking up glare and dark strips by the walls. That code is in `analyzeShot` and is effectively switched off by its thresholds.
2. **Roller shades** on the window wall aren't modelled. The sofa and the person block the lower glass, so brightness and texture per row don't separate shade from glass.
3. **Small pieces.** The black side table is missing, and the Eames desk chair is a generic chair.
4. **Camera positions** are loosely constrained; all four come out near the middle. More shared wall evidence, or matching features between photos, would pin them.
5. **Door width on the partition** reads too wide (about 3 m).
6. **Hosting.** The hosted artifact can't serve `.onnx` files, so the scan only works when the app runs locally.
