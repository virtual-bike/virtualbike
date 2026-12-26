# Building the road rider

The app ships [racer.glb](../../public/art/racer.glb). No extra downloads or model processing are needed to start a ride. The optional steps below rebuild the skinned mesh with Node.js 22.18 or newer after `npm ci`.

## Sources

The original [tevy Cyclist v1 LOD0](https://tevy.dev/models/cyclist) is stored here as `cyclist.glb`. It supplies the skeleton, hands, hair, jersey, bib shorts and shoes. The face, neck, arms and lower legs are derived from the MakeHuman HM08 mesh and adult male targets. Both inputs are available under CC0. See the [MakeHuman asset terms](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.md). The generated mesh is also released under CC0.

Download the six geometry inputs from the pinned MakeHuman revision. These commands work in Bash from the repository root.

```sh
set -e
directory=.local/rider-source
mkdir -p "$directory"
base=https://raw.githubusercontent.com/makehumancommunity/makehuman/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data
curl -fsSL "$base/3dobjs/base.obj" -o "$directory/base.obj"
for name in caucasian-male-young african-male-young asian-male-young \
    universal-male-young-maxmuscle-averageweight universal-male-young-maxmuscle-minweight
do
  curl -fsSL "$base/targets/macrodetails/$name.target" -o "$directory/$name.target"
done
node tools/rider/build.mjs "$directory"
node --test tests/rider.test.mjs
```

## Modeling and rendering

- [athlete.mjs](athlete.mjs) blends the body targets, aligns the limbs to the bind pose and assigns weights across the elbows, knees, neck and ankles. Limb seams sit under the cuffs, shorts and shoes.
- [fit.ts](fit.ts) shapes the garment panels. Its island table depends on the original tevy vertex order. Rebuild that table before changing the source model.
- [build.mjs](build.mjs) joins the fitted kit and athlete in one skinned mesh, lofts a collar from the jersey seam and rounds the limbs. [export.mjs](export.mjs) writes meshopt-compressed geometry with the original inverse bind matrices.
- The custom `_FIT` attribute holds pattern coordinates and a part ID for the [runtime material](../../src/kit.ts). A generic glTF viewer shows an untextured mesh. The game adds the fabric, colors, helmet, glasses and riding pose. Changes to the pattern shader do not require rebuilding the model.
- The side camera uses all 45,328 body triangles. Other views use a simplified index buffer with locked boundaries, sharing the same skeleton, attributes and inverse kinematics. The tests load the shipped GLBs, check hand and shoe contacts against bicycle surfaces and track the joints through a complete pedal revolution.
