# Plumb: guided room scan to a clean low-poly room model

You are extending Plumb (Vite + React 18 + three.js, in `plumb/`). Today Plumb turns ONE photo into a
depth mesh. Its 3D view is a torn, stretched sheet of photo texture, and the user is right that it looks bad.
Replace it with a **guided multi-photo scan** that produces a **clean, architectural, low-poly model**
of the room: a rectangular box with real dimensions, plus simple polygon stand-ins for what is in it.

## Product principle

People don't want a point cloud. They want what an architect's card model gives you: the room's true
size, where the windows and doors are, and what furniture is already there, drawn simply enough
to plan around. **Assume structure, measure only what the structure leaves open.**

- The room is a rectangular prism. Never draw an irregular surface. The unknowns are only width,
  depth, height and where the camera stood inside it.
- Openings (windows, doors) are rectangles cut into a wall plane.
- Wall art, mirrors and curtains are thin rectangles on a wall plane.
- Furniture is a small set of parametric low-poly kinds (sofa, bed, table, chair, storage/shelf,
  plant, lamp, appliance, rug, TV), each sized by measurement, clamped to plausible real-world
  ranges, and aligned to the nearest wall.
- Textures are simplified into flat colors taken from the photos. No photo texture on the model.

## Flow

1. **Scan intro.** A small 3D generic cube room (4 × 4 × 2.6 m, outlined in chalk blue) with
   a figure standing in the middle and four numbered arrows, one to each wall. Copy: stand near the
   middle, phone upright at chest height, one photo of each wall, turning right each time.
   Buttons: "Start camera" (primary), "Upload photos instead", "Try the sample room".
2. **Capture** (`getUserMedia`, rear camera, `facingMode: environment`). Full-bleed live video with:
   - a top-down map of the generic room: captured walls drawn solid, the current wall in chalk blue
     with an arrow from the figure, the rest dashed;
   - a level line from the device's pitch and roll (DeviceOrientation) when available, turning
     green-ish ink when the phone is upright within ±6°. Never block the shutter on it;
   - "Wall 2 of 4. Turn right to face the next wall." Shutter, thumbnails with retake, Finish.
   - When a compass heading is available, record each shot's heading and pitch. Otherwise use
     0°/90°/180°/270° by order, and the depth-fitted tilt.
   - iOS: request DeviceOrientation permission from the Start tap. Camera denied or missing:
     say so plainly and offer upload.
3. **Build.** A progress list per photo ("Reading wall 1: depth, surfaces, objects"). The 3D view
   shows the generic cube, then animates (~700 ms, eased) to the fitted box with objects popping in.
4. **Plan.** The stage gets two views:
   - **Room** (default): the low-poly model with orbit. Dollhouse cutaway: hide the ceiling and
     any wall whose outward side faces the camera. Placed furniture lives in the same frame.
   - **Photos**: look through any of the scan photos (a strip of thumbnails) with furniture
     overlaid in perspective and occlusion against real objects. It is the same world frame:
     each photo camera sits at the scan position with its own yaw.
   Measure works in both. Room size appears in the Brief panel and the toolbar.

## Method (per photo, on device, in one Web Worker)

- **Depth:** Depth Anything V2 Small (existing). **Surfaces and objects:** SegFormer-B0 ADE20K
  (`Xenova/segformer-b0-finetuned-ade-512-512`, q8, 4.4 MB) → 150-class label map (argmax of
  logits, 128 × 128).
- **Metric scale:** fit disparity = a/Z + b on pixels **labelled floor** (not "the lower half")
  using the camera height and pitch. Pitch from the sensor if present, else the wall-uprightness
  search that already exists.
- **Point grid:** unproject a 96 × 72 grid into the shot frame (x right, y up, −z forward) with
  label and color.
- **Facing wall distance:** wall-labelled points in the middle 50% of columns with y in
  [0.4, 2.2]: the 60th percentile of forward distance. Side walls, when wall points are seen at
  the image edges nearer than the facing wall, give left and right distances.
- **Ceiling height:** median y of ceiling points, else the 95th percentile y of wall points, clamped
  to [2.2, 3.6], default 2.6.
- **Objects:** connected components of each object class on the label map (min 0.4% of pixels).
  Each component becomes 3D points, then a robust box (5–95th percentiles), then a kind via a
  class table. Floor objects: front face measured, depth from class prior; pushed back against a
  wall if within 0.45 m; rotated to face into the room from the nearest wall. Wall objects:
  projected onto the nearest wall plane as (u0, u1, v0, v1). The outside view through a window
  (sky, building, tree) counts as window.
- **Fusion:** rotate every shot into the room frame by its yaw. The box takes the facing distances
  (front, right, back, left) with side-wall evidence as fallback, and assumed 1.2 m behind the
  camera for missing walls (flagged "assumed" in the UI). Merge objects of the same kind whose
  footprints overlap (IoU > 0.25) or whose wall spans overlap. Colors are averages of
  the segmented pixels, pulled 35% toward plaster so the model stays calm.

## Look

An architect's study model, in Plumb's palette:
- walls warm off-white, sampled tint, flat shading, 4 cm thick, cut caps darker;
- floor in the sampled floor color with faint board lines when it reads as wood;
- windows: white frame with mullions, pale sky-blue translucent glass; doors: panel and frame;
- furniture in sampled colors, pulled toward plaster;
- Plumb's own (purchasable) pieces render as now, at full color with tags, so you can always tell
  new from existing;
- soft hemisphere light plus one shadowing sun; a contact-shadow ground; chalk-blue 50 cm floor grid
  while dragging.

## Acceptance

- The sample scan (4 rendered shots of a known 4.6 × 5.4 × 2.7 m room with a window, a door, a
  bookcase, a sofa and a print) fits width, depth and height within 10%. Window and door land on
  the correct walls, within 30 cm of their true centers.
- A real scan never shows torn geometry. With 1 photo it still yields a box, with assumed sides
  labelled.
- Camera denial, a missing sensor, a model load failure and fewer than 4 photos each degrade with a
  plain sentence, never a dead end.
- Placed furniture can't leave the box. It drags on the floor in both views.
- No console errors. Mobile 375 px works: capture is full screen, controls reachable by thumb.
