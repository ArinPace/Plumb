# Plumb: four photos to a 1:1 low-poly room

You are improving Plumb's room scan (`plumb/src/lib/scan.js`, `roommodel.js`). The test set is four iPhone photos of a real study room, `plumb/public/dev-scan/1-4.jpg`, one per wall, taken turning right:

1. A wall-to-wall rail shelving system with floating desks and drawer units. A window wall is at the left edge.
2. A black steel-framed glass partition with a door, about 10 panes by 4.
3. Rail shelving with a large wall-mounted screen centered over two drawer cabinets, with floating desks either side.
4. A full-height window wall with mesh roller shades and a mustard sofa in front of it. Shelving on both side walls.

The room also holds a grid-pattern rug, a wood coffee table, two tan lounge chairs with chrome arms, a moulded plywood chair and a black side table.

**Goal.** From photos like these, build a low-poly model that a person who knows the room recognises at a glance:
- The room box is to scale.
- Every large thing is the right kind, the right size and in the right place: shelves at their real heights, desks at desk height, the screen centered on its wall, glazing with its real grid, sofas and chairs where they stand.

## What "good" means (check every iteration)

1. **Reprojection.** Render the model from each photo's solved camera. The silhouettes of walls, openings, shelving, desks, screen and furniture should line up with the photo. Judge side by side and by overlay, not by looking at the model alone.
2. **Known sizes as rulers.** Ordinary objects come in standard sizes:
   - desks and worktops are 0.72–0.76 m high;
   - a door is 2.0–2.15 m high;
   - a dining or side chair seat is 0.43–0.47 m;
   - a sofa seat is about 0.42 m and its back about 0.8 m.
   A solved model should land inside these ranges without being forced. If it misses them, the scale or the lens is wrong. Fix the cause and don't clamp the symptom.
3. **Synthetic truth.** A rendered sample scan with known dimensions (`renderSampleScan`) must still fit within 5% after every change.

## Method

1. **Perception.** Use SegFormer-B4 (ADE20K) instead of B0. B0 misses whole sofas and fragments the shelving. Treat pillow, cushion and blanket as parts of the seat they rest on. A person is evidence that something to sit on is underneath.
2. **Lens.** Read the 35 mm-equivalent focal length from EXIF when the file still has it. iPhone 0.5× photos are about 13 mm, which is a 90°+ vertical field of view, so a default lens guess is badly wrong for them. Without EXIF, solve field of view and tilt together. The room is a box, so the walls are vertical and adjacent walls meet at 90°. Pick the lens and tilt that make the rebuilt walls most upright and most square, pooled over all photos, since one phone took them all.
3. **Pose per photo.** People don't stand in one spot or face each wall squarely.
   - Measure each photo's yaw offset from the facing wall's plane.
   - Solve the room box and every camera position together, by least squares over all wall distances seen: facing wall, plus side walls when visible. Keep a weak prior that the cameras are near each other.
   - Photo 1's camera is the origin.
4. **Wall orthophotos.** With a camera solved against a wall plane, resample that wall from the photo into a metric image, in meters along the wall and above the floor. Measure wall-mounted things on it, not in perspective:
   - shelf boards: long horizontal edges inside the shelving region, then board heights and spans;
   - uprights: vertical rails;
   - desks and drawer units: the desk-labelled band near 0.74 m and the solid block under it;
   - the screen's rectangle;
   - glazing: the mullion grid, as dark or light thin lines in the window region, with their color.
5. **Floor objects.**
   - Footprint from the object's points nearest the floor, and depth from class priors when the back is hidden.
   - Orientation: square to the nearest wall, or facing the room center.
   - Merge the same object seen from two photos in the room frame.
6. **Poly vocabulary, parametric and measured.**
   - rail shelving: uprights, boards with lips, floating desks, drawer boxes;
   - glazed partitions and windows with a measured grid and frame color, and roller shades;
   - a wall screen with a bezel;
   - sofa, lounge chair (chrome arms), shell chair, side table, coffee table, rug with its grid.
   - Flat colors, normalized from the photos. No photo textures.

## Process

Iterate on the real photos:
1. solve;
2. render from every camera;
3. compare to the photos;
4. fix the worst mismatch;
5. repeat.

Stop when the reprojection matches and the known-size checks pass. Then check the synthetic scan and the existing single-photo path still work, and that nothing regresses in the UI.
