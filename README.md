# BPA.js

Surface reconstruction in JavaScript with the Ball-Pivoting Algorithm. Give it
points with normals, and it returns a triangle mesh. It runs in browsers and
Node, and has no runtime dependencies.

![The BPA.js demo showing the Stanford bunny, reconstructed from ten raw range scans](docs/bunny.png)

This is a port of the in-memory reconstruction in
[BPA.jl](https://github.com/ctsilva/BPA.jl). On the four benchmark inputs below,
both produce exactly the same triangles.

## Install

The package is not on npm. Install it from GitHub:

```sh
npm install github:ctsilva/BPA.js
```

You can also copy `index.js` and `src/` into a project. They are plain ES modules
and need no build step.

## Usage

```js
import { reconstruct } from 'bpa-js';

const positions = new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 1, 0]);
const normals = new Float64Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
const { triangles, stats } = reconstruct(positions, normals, [0.8, 1.5]);
console.log(triangles); // Uint32Array [0, 1, 2, 1, 3, 2]
console.log(stats.trianglesPerPass); // [1, 1]
```

`reconstruct(positions, normals, radii, options)` takes:

- `positions`: flat xyz triples.
- `normals`: one outward normal per point, of any length. A point with a zero
  normal cannot start a component, but the ball can still reach it.
- `radii`: one ball radius or a list, in the unit of the points. Each radius gets
  one pass, from small to large.
- `options.maxSeeds`: the most components to start, over all passes. Default
  Infinity.
- `options.seedNeighbors`: how many nearest neighbors to pair when looking for a
  starting triangle. Default 100. Infinity tries every pair within two radii.
- `options.onBatch`: receives the triangles while they are made.

It returns `triangles`, a Uint32Array with three zero-based point indices per
triangle, and `stats`. The inputs are not modified.

**Choosing a radius.** For nearly uniform samples, try 1.5 times the mean
spacing. Larger balls can bridge gaps and miss fine details. Adding a second,
larger radius can fill holes that the first one leaves.

To receive incremental results, pass an `onBatch(indices)` callback in the
fourth argument. Each Uint32Array contains up to 4,096 new triangles and owns
its buffer, so it can be transferred to another thread. Concatenating the
batches gives the returned triangle array.

The voxel grid packs positions by cell. The front uses triangle offsets as
directed edge IDs and walks faces in creation order. Each pivot compares
contacts using 2D dot and cross products. A second scan breaks simultaneous
hits using mesh connectivity and vertex IDs. Reconstruction is synchronous
and in memory. For interactive use, run it in a worker.

The library covers reconstruction only. BPA.jl's normal estimation, mesh repair,
component filtering, general file converters, and CLI are not included.

## Interactive WebGPU demo

The demo is a single HTML file that works offline. Build it with Node 24:

```sh
git clone https://github.com/ctsilva/BPA.js
cd BPA.js
npm install
npm run demo
```

Then open `dist/bpa.html` in Chrome with WebGPU enabled. On macOS,
`make pointcloud` builds and opens it.

A fresh clone includes only the synthetic sphere. The build adds the other samples
when it finds their data, as described below.

The WebGPU viewport follows Comba BSP Explorer's perspective camera, light
blue background, and two-sided flat lighting. Toggle **Reference floor** and
**Bounding box** independently. **Smooth shading** interpolates vertex normals
instead of using each triangle's normal. These controls leave the mesh unchanged.

Select a cloud, drag to orbit, right-drag or Shift-drag to pan, and scroll to zoom. Press
**F** to fit. Change the ball radius to rerun reconstruction. A second pass
tries twice that radius. The worker streams triangles as it builds the mesh
and is terminated when settings change. Use **Mesh growth** to replay or scrub
through creation order. The results and OBJ download describe the full mesh,
including when playback is paused. The bunny slider shows millimeters and its
OBJ uses the original meter coordinates. LiDAR exports use local meters.

### Stanford bunny

The bunny is not included. The build looks for it in a BPA.jl checkout next to
this one:

- `../BPA.jl/data/bunny/reconstruction/bun_zipper.off` is the zippered model,
  converted to OFF.
- `../BPA.jl/data/bunny/data/` holds the ten raw scans as `.off` and `.xf` files,
  and their list, `bunny_scans.txt`.

Download the data from the
[Stanford 3D Scanning Repository](https://graphics.stanford.edu/data/3Dscanrep/).
The [BPA.jl scripts](https://github.com/ctsilva/BPA.jl/tree/main/scripts) convert
the raw scans, and need trimesh2.

Choose **Stanford bunny · raw scans** to reconstruct the ten registered views
listed in `bunny_scans.txt`. The build reads each
OFF file, derives normals from its triangles, and applies the matching XF
transform. It retains all 362,272 samples in list order. The single 1.25 mm
pass uses 162,289 distinct vertices in the mesh. Overlapping views supply many
nearby samples. **Show points** overlays all inputs, including the unused ones.
The separate **Stanford bunny** preset uses the smaller zippered model.

### LiDAR surveys

The demo can also show crops of two FIELDViewR mobile LiDAR surveys, which are not
distributed here. The build looks for them in `~/data/pointclouds`, or in the
folder given by `POINT_CLOUDS`. To leave them out, point it to an empty folder.

**The generated HTML file embeds the points of every sample it finds.** Do not
share a build that contains survey data unless you have permission.

The build reads selected COPC chunks from `VLX-001.copc.laz` and
`MX50-002.copc.laz` (LAS format 7). The presets in `scripts/build.mjs` use
the FIELDViewR panorama locations r1-00012 and pano_000001_000033, respectively.
Both surveys use US survey feet. The extractor converts to local meters and
keeps one point per occupied voxel (8.5 cm for VLX, 11 cm for MX50).

The worker estimates normals by local PCA once per selected scan and orients
them toward its panorama location. This can misorient surfaces seen from
other viewpoints. Vegetation, occlusions, and sparse returns can leave holes.
The demos use fixed crops, independent of the camera. WebGPU draws the geometry
and the JavaScript worker performs PCA and BPA.

## Development

```sh
npm test               # Node regression tests
npm run lint           # formatting and lint checks
npm run typecheck      # types of the library
npm run bench          # timings
npm run test:browser   # uses the built demo in Chrome
```

### Project layout

- `demo/` holds the page (`main.js`), WebGPU renderer (`renderer.js`, `scene.wgsl`), camera,
  normal estimator, and worker.
- `scripts/` builds the offline demo and extracts the two survey crops.
- `tests/browser.mjs` exercises the built demo in Chrome via `npm run test:browser`.
- `index.js` exports the public API.
- `src/` is the library:
  - `reconstruct.js` validates the input and runs one pass per radius.
  - `ball.js` rests a ball on a triangle and pivots it around an edge. `trajectory.js`
    has the geometry of that turn.
  - `front.js` stores the mesh and its open edges.
  - `seeds.js` finds triangles to start from.
  - `grid.js` finds nearby points.
- `test/` contains the Node regression tests.
- `bench/` contains the JavaScript benchmark and Julia reference runner.
- `fixtures/` provides shared sample clouds for tests and benchmarks.
- `docs/` holds the screenshot above.

The code follows the conventions of [Autark](https://autarkjs.org/), in plain JavaScript:

- Start each file with a `@module` comment that says what it is for.
- Give a class to anything that holds state, with `#private` members.
- Name numeric constants in `UPPER_CASE`, with a comment that gives the unit or the reason.
- Describe parameters and types with JSDoc. `npm run typecheck` checks those of the library.
- Comment on why, not on what the next line does.

`npm run format` formats the code, and `npm run lint` checks it.

## Verification and speed

Apple M5, Node 24.20.0, Julia 1.12.7. Median of seven reconstructions after
one warm-up per input. Timings exclude file reading, sample generation,
aligning scans, and deriving bunny normals. Julia receives a prebuilt PointCloud. JavaScript
includes array validation and normal normalization.

| Input                                 |  Points | Triangles | JavaScript |      Julia |
| ------------------------------------- | ------: | --------: | ---------: | ---------: |
| Fibonacci sphere                      |   5,000 |     9,996 |    10.3 ms |    10.3 ms |
| Fibonacci sphere                      | 100,000 |   199,996 |   207.2 ms |   263.9 ms |
| Stanford bunny, radii 0.002 and 0.004 |  35,947 |    71,487 |    80.3 ms |    91.3 ms |
| Raw bunny, 10 scans, radius 0.00125   | 362,272 |   323,934 | 1,301.7 ms | 1,157.1 ms |

All four index streams matched exactly after converting Julia's indices to
zero-based values. Floating-point differences can change contact decisions on
other inputs. Performance depends heavily on points per ball and runtime.

The benchmark skips the bunny inputs if their data is missing. To repeat the
comparison with Julia, install BPA.jl and its dependencies in a sibling checkout
with the bunny data, and run this on a little-endian machine:

```sh
refs=$(mktemp -d)
julia --project=../BPA.jl bench/reference.jl "$refs"
npm run bench -- "$refs"
```

## Reference and license

F. Bernardini, J. Mittleman, H. Rushmeier, C. Silva and G. Taubin, _The
Ball-Pivoting Algorithm for Surface Reconstruction_, IEEE Transactions on
Visualization and Computer Graphics 5(4), 349–359 (1999).

The code is under the [MIT license](LICENSE). The bunny in the screenshot comes from
the Stanford Computer Graphics Laboratory. The license does not cover the scan data.
