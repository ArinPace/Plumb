# Plumb Ultra · local GPU renderer

The main application keeps the browser-only scan and shopping flow. This optional single-user service serves the built site on loopback and adds an Ultra render button. The website sends a measured empty shell, orbit direction and up to two 256 × 256 RGBA samples to that local service. The service writes temporary inputs, textures, Blender scenes and PNGs. Its terminal shows the job directory. Save downloads before closing the service. A normal Ctrl+C cleans its temporary directory. Forced termination may leave files in the system temp folder.

## Reproduce on Apple Silicon

From the plumb directory, use Node 18+ and Python 3.11. The first setup needs internet access for packages and weights.

```sh
npm ci --ignore-scripts
npm run build
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r ultra/requirements.txt
python ultra/setup_weights.py
python ultra/server.py
```

Open http://127.0.0.1:5190 in Chrome. To change port, set PLUMB_PORT before starting. The provided build uses Metal by default. PLUMB_GPU and PLUMB_SAMPLES override the Cycles compute backend and sample cap. Only Metal on an Apple M1 has been tested here. The ONNX and OpenCV passes use CPU. The path tracing pass uses GPU. The service serializes jobs and returns HTTP 409 when busy. It is designed for local evaluation. Do not expose it to the internet. A production service would need authentication, per-user storage and isolation, resource limits and retention controls.

## Use

Upload room photos in clockwise order and choose Build room. Orbit in Room mode and select Ultra render. The renderer includes the displayed study furnishings and placed shopping models, including floor lamps. Use Empty room before rendering a bare shell. Uncalibrated scans use the measured shell with their placed shopping models. The control requires at least one unobstructed wall or floor sample. During rendering the enhanced maps replace the scan textures on the interactive model. The result dialog provides the PNG, packed Blender file and maps. Back to 3D resumes interactive rendering. Rotate and run Ultra again for another still. The camera direction is preserved and framing is automatic. The last result is a snapshot and does not track further edits. The browser discards the Ultra state on reload.

## Models and limits

The setup script checks SHA-256 hashes for [FSRCNN x3](https://github.com/Saafke/FSRCNN_Tensorflow) and [DeepBump](https://github.com/HugoTini/DeepBump). These upstream weights are fetched separately. Review their terms before redistribution. FSRCNN enhances one tile per sampled surface class to 768 × 768. DeepBump predicts normal maps with overlapping 256-pixel windows. Roughness is a luminance heuristic. Color is estimated from a rectified, partially de-lit sample. The source photographs do not measure reflectance or hidden texture. Planks use approximate widths, material repetition and randomized end joints. Metal and glass are parametric. The exterior opening guides simulated daylight. Cycles renders an open-top cutaway at 1600 × 1200 with denoising. It cannot reconstruct unseen exterior scenery or exact incident light.

## Checks

Run node scripts/test-surfaces.mjs and npm run build. With the server running, the optional Python check below uses a temporary Chrome profile and requires playwright and Chrome. It writes an empty room description and two screenshots to the specified local directory. Treat these artifacts as private.

```sh
pip install playwright
python ultra/check.py http://127.0.0.1:5190 ./results first.HEIC second.HEIC third.HEIC fourth.HEIC
```

To export an offline interactive snapshot, use node scripts/pack-room.cjs results/empty.json JOB_DIRECTORY preview.html before shutting down the server. JOB_DIRECTORY is the individual render directory printed by the test under the server's temp folder. The exported HTML includes the mesh parameters and generated maps only. No GPU backend is needed to view it.

## Study 01 · calibrated furniture

Select the four original frames IMG_0670 through IMG_0673 in that order and assign walls 1 through 4. Tick **Study 01** in the upload review before building. The checkbox is available for four ordered views. Only use it on that reference set. The uploaded photos supply the appearance. The preset adds manually authored geometry and sample coordinates, scaled to the scanned wall lengths. It does not infer arbitrary furniture from other sets of four images.

The calibrated path sends the current shell and its furniture to the local Ultra service. Use Empty room for a bare room with the same exterior, then Original room to bring the study back. Placed floor lamps export their position and estimated shade profile to Cycles. GPU jobs need a compatible Blender device. GitHub and static hosts serve source and WebGL assets only.

- src/lib/studyPhotos.js contains the image-space control points. The street view is rectified from the upper part of the window and the lower shade is continued over the occluded portion. The TV uses the photographed display. Crops of leather-like upholstery, wood, textiles and plywood are normalized to estimated base colors. A fixed window image has no exterior parallax.
- src/lib/study.js constructs the curved surfaces, bent frames, shelving and props in metres. The daybed behind the person and bedding, table supports, hidden chair backs and other concealed surfaces are estimates. Shelving and books use approximate placement. Personal belongings and occupants are omitted.
- src/lib/exportDetails.js transports indexed meshes, normals, UVs, transforms and cropped textures. ultra/mesh_import.py restores those attributes in Cycles. Hidden wall assemblies are removed for a cutaway. Lighting approximates diffused daylight from the exterior and warm spill through the partition. The plate is excluded from shadow and diffuse rays.
- The site and local service keep the photographed screen and exterior in the generated scene. Review these before sharing the private HTML, images or Blender files. The source distribution does not include the user's photos, scene files or sampled texture crops.

Run node scripts/test-study.mjs for the geometry and clearing checks. Run python ultra/check.py URL OUTPUT F1 F2 F3 F4 --study to test both orbit directions in the calibrated flow. For export use the generated empty.json filename as above even in study mode. The exporter uses the geometry calibration and the textures in the local job payload. The original web solver and placement engine keep their estimated object footprints for collision detection, so those can differ from the detailed models.
