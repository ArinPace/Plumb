# Build prompt: photo to 3D scale model

This is the follow-up prompt for Plumb (see `PROMPT.md`). It's written to be handed to a strong coding model working inside the existing `plumb/` codebase.

---

## Role

You are a graphics and computer-vision engineer who ships to browsers. You are extending Plumb, a working React + three.js app, so that a single room photo becomes a true-to-scale 3D model of the room, measured in meters. Judges will try it live on their own photos. It has to run entirely on the device: no server, no API key, no upload.

## What "a 3D scale model" means here (acceptance criteria)

1. From one photo, Plumb builds a textured 3D mesh of the room: floor, walls and the real objects in it, in meters, in the same world frame as the furniture (camera at `(0, h, 0)` looking down −Z, floor at `y = 0`).
2. The user can switch between **Photo** and **3D model** views. In the 3D model they can orbit around the reconstructed room with the placed furniture inside it, still dragging and rotating pieces.
3. Scale is real. A **Measure** tool draws a chalk-blue line between any two points clicked on the photo or the model and labels the distance in meters, to within roughly ±10% on a fitted photo.
4. Plumb reports the room it measured: visible floor width × depth, and the distance to the back wall. Placement keeps furniture inside those bounds.
5. Real objects hide furniture placed behind them in the photo view (depth occlusion), with a toggle.
6. It degrades honestly. If the model can't load or WebGL/WASM is missing, the photo view keeps working and the UI says why. It never fakes a model.

## Method (do it this way; it's what makes the scale real)

**1. Monocular depth, in a worker.** Run Depth Anything V2 Small (`onnx-community/depth-anything-v2-small`, quantized ONNX, about 27 MB) with Transformers.js (`@huggingface/transformers`) inside a Web Worker. Use WebGPU when present, otherwise WASM. Bundle the model files and the onnxruntime WASM files with the app (`public/models/…`, `public/ort/…`), and set `env.allowRemoteModels = false`, so it works offline and inside sandboxed hosts. Report load and inference progress to the UI as real percentages. The output is *relative inverse depth* (disparity): bigger means closer, known only up to an unknown scale and shift.

**2. Recover metric scale from the floor.** Plumb already has a floor calibration (camera height `h`, tilt, vertical FOV) that the user fits with a 50 cm grid; the sample room's is exact. For every pixel whose camera ray hits the floor plane, the true metric depth `Z_floor` is known analytically. Model disparity is affine in inverse depth: `d ≈ a · (1/Z) + b`. Fit `a` and `b` by least squares over floor-candidate pixels (lower part of the frame, rays that hit the floor between 0.5 and 8 m). Make the fit robust to rugs, sofas and clutter covering the floor: fit, drop the worst 40% of residuals, refit, and repeat twice. Then `Z = a / (d − b)` for every pixel, clamped to [0.3, 12] m. Re-solve whenever the calibration changes. It's pure math and must run in milliseconds, with no re-inference.

**3. Unproject into a mesh.** Use a pinhole camera from the calibrated FOV and the photo's aspect ratio. Unproject a grid of about 200 × N samples into camera space, then into world space with the camera's tilt and height. Build an indexed `BufferGeometry`, UV-mapped to the photo. Drop triangles that span a depth discontinuity (an edge whose depth ratio is above about 1.12, or whose stretch is grazing), so foreground objects don't smear into the walls behind them.

**4. Measure the room.** Floor points are those within ±6 cm of `y = 0`. Report the 5th to 95th percentile extents of their x and z as the visible floor width and depth, plus the median depth of the upper-middle band as the back wall. Clamp furniture placement inside those bounds.

**5. Views and tools.**
- **Photo view:** the depth mesh is rendered with `colorWrite: false` first, with a small polygon offset, so it writes depth only. Furniture behind real objects gets hidden.
- **3D model view:** hide the photo and show the textured mesh. Orbit controls aim at the room's center; furniture keeps its drag and rotate. Pointer-down on a piece takes priority over orbiting.
- **Measure:** two clicks raycast against the depth mesh and draw a line with a distance label (projected HTML, tabular figures). Esc or a third click starts over.

## Design and copy (unchanged contract from `PROMPT.md`)

Use the same plaster, graphite and chalk-blue palette. Measurements are chalk-blue lines, the way a builder snaps a chalk line. Status is plain and specific: "Building the 3D model: 64%", "Room model ready. About 4.8 × 5.2 m of floor in view." The toggle reads **Photo / 3D model**. The tool is called **Measure**. No spinners without numbers, no "AI magic" language.

## Quality bar

Inference runs off the main thread, and the UI stays responsive during it. Repeat runs on the same photo come from cache. Nothing is left in GPU memory after the photo changes. The build passes. Test it on the sample room, where the ground truth is known: the measured width of the back wall should come out near 5.8 m. Then test it on a real photo.
