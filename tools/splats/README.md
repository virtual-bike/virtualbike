# Local KITTI street experiment

Run `npm run dev` from the repository root and visit [street.html](http://127.0.0.1:5173/street.html) after training. The preview uses the local worlds API, with a dedicated renderer for the reconstructed street. The production app and map browser do not include the scene. The previous procedural experiment remains at [splats.html](http://127.0.0.1:5173/splats.html).

## Data and rights

The input is [KITTI Raw](https://www.cvlibs.net/datasets/kitti/raw_data.php), sequence `2011_09_26_drive_0039_sync` by Andreas Geiger, Philip Lenz, Christoph Stiller and Raquel Urtasun, *Vision meets Robotics: The KITTI Dataset*, IJRR 2013. The data and adapted street reconstruction are [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/). Keep this non-commercial experiment separate from application assets. Retain attribution and the same licence when sharing the adapted street. See the [dataset terms](https://www.cvlibs.net/datasets/kitti/).

## Rebuild

Use the rectified and synced sequence plus the September 26 calibration archive. In the ignored `.local/real` folder, put the three camera and sensor calibration text files in `2011_09_26/`. Copy the contents of each sensor's `data/` folder to `0039/image_02/`, `0039/image_03/`, `0039/velodyne_points/` and `0039/oxts/` respectively. Keep the ten-digit filenames. Only frames 36 through 207 inclusive are needed.

Use a CUDA-capable PyTorch environment with a compatible CUDA toolkit and Ninja. This experiment used gsplat 1.5.3, NumPy, SciPy and opencv-python-headless. Run `python tools/splats/train.py` from the project root. It writes a local model to `.local/worlds/kitti-0039/`, replacing the previous export. The JSON chunks carry base64-encoded 32-byte splat records. The route uses calibrated camera poses, with the beginning and end trimmed for view overlap. The bike height and shadow plane are approximations.

Every tenth frame pair is held out from training and initialisation. The script reports mean PSNR over the 17 held-out left images using the training renderer before export. It also saves a rendering of frame 100 in `.local/real/check-10000.png` for comparison with `.local/real/0039/image_02/0000000100.png`. The browser uses quantised colours and rotations, a cropped field of view, and a small lateral offset between the stereo cameras. Its output differs from these evaluation images.

## Street mesh

[简体中文](Street.zh-CN.md) · [Compare locally](http://127.0.0.1:5173/compare.html#mesh)

A tests scanned asphalt on the existing Lake Washington Boulevard world. Asphalt uses 2.32 MB of shared Poly Haven normal and roughness maps by default. Append `&pavement=off` to compare the previous surface. Repairs, cracks and shoulder debris are synthetic. Road samples, grades and DEM backgrounds stay unchanged.

B uses rectified left photos, LiDAR, calibration and OXTS from **frames 20–207** of the KITTI sequence above. Use the same input layout. The CPU builder requires NumPy, SciPy and opencv-python-headless. No Gaussian model or CUDA installation is needed. Run from the VirtualBike root with a new output directory.

```sh
python3 tools/splats/street_mesh.py .local/worlds/karlsruhe-mesh
node tools/geo/check.mjs .local/worlds/karlsruhe-mesh
node skills/virtualbike-map-builder/scripts/pack-world.mjs .local/worlds/karlsruhe-mesh .local/karlsruhe-mesh.vbike
npm run dev
```

The script places the rider at the original camera path and estimates wall offsets from the dominant LiDAR return in each 10 m slab. It rejects closer objects by projected scan depth and samples nearby unobstructed views into one 3968 × 1072 atlas. In this sample 92.6% of the facade texels pass that filter. It cannot guarantee correct correspondence. Missing areas use estimated plaster. Building boundaries, roofs, planters, sidewalk and road are approximations. Some vehicles and shadow discontinuities remain. The street is local and non-commercial under the KITTI licence above.

Open the [combined ride](http://127.0.0.1:5173/?world=karlsruhe-mesh&pavement=scan&previewM=54) or [compare](http://127.0.0.1:5173/compare.html#mesh) in the Vite dev server. The divider uses two live views. The lake and RideSplat tabs require the local `lake-washington` and `karlsruhe-roadside` worlds respectively. The latter comparison changes the base streetscape as well as the renderer.
