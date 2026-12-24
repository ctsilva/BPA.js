# BPA.js

A dependency-free JavaScript port of the in-memory Ball-Pivoting Algorithm in
[BPA.jl](../BPA.jl). It reconstructs an indexed triangle mesh from oriented
points using one or more ball radii. The core uses standard ES modules and typed
arrays. The tests and benchmark run in Node.

## Interactive WebGPU demo

Open [dist/bpa.html](dist/bpa.html) in Chrome with WebGPU enabled. The file
contains the renderer, a worker, and the available samples. It works offline.
**The generated file includes local survey data when available.** Keep it
private unless you have permission to share the embedded samples.

To rebuild, use Node 24 and install the development dependencies with
`npm install`. The build also recognizes installed dependencies in the sibling
`../autark-pointcloud` checkout. The reconstruction library itself has no
runtime dependencies.

- `make demo` or `npm run demo` builds the file.
- `make pointcloud` builds and opens it on macOS.
- `POINT_CLOUDS=/path/to/folder make demo` overrides `~/data/pointclouds`.
  Use an empty directory to omit FIELDViewR. The bunny is included when
  `../BPA.jl/data/bunny/reconstruction/bun_zipper.off` exists. The sphere is
  always available.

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

### Raw Stanford bunny

Choose **Stanford bunny · raw scans** to reconstruct the ten registered views
listed in `../BPA.jl/data/bunny/data/bunny_scans.txt`. The build reads each
OFF file, derives normals from its triangles, and applies the matching XF
transform. It retains all 362,272 samples in list order. The single 1.25 mm
pass uses 162,289 distinct vertices in the mesh. Overlapping views supply many
nearby samples. **Show points** overlays all inputs, including the unused ones.
The separate **Stanford bunny** preset uses the smaller zippered model.

### FIELDViewR samples

The build reads selected COPC chunks from `VLX-001.copc.laz` and
`MX50-002.copc.laz` (LAS format 7). The presets in `scripts/build.mjs` use
the FIELDViewR panorama locations r1-00012 and pano_000001_000033, respectively.
Both surveys use US survey feet. The extractor converts to local meters and
keeps one point per occupied voxel (8.5 cm for VLX, 11 cm for MX50).

The worker estimates normals by local PCA once per selected scan and orients
them toward its panorama location. This can misorient surfaces seen from
other viewpoints. Vegetation, occlusions, and sparse returns can leave holes.
The demos use fixed crops, independent of the camera. WebGPU draws the geometry
and the JavaScript worker performs PCA and BPA. This demo does not modify Autark.

## Usage

```js
import { reconstruct } from './index.js';

const positions = new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 1, 0]);
const normals = new Float64Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
const { triangles, stats } = reconstruct(positions, normals, [0.8, 1.5]);
console.log(triangles); // Uint32Array [0, 1, 2, 1, 3, 2]
console.log(stats.trianglesPerPass); // [1, 1]
```

Pass flat xyz triples with one outward normal per point. The function normalizes
normals internally and leaves the inputs untouched. Zero normals cannot seed a
triangle but can be accepted during pivoting. Each consecutive triple in the
returned Uint32Array contains zero-based indices into the original points.

Supply a positive radius in point coordinate units or a list processed in
ascending order. For nearly uniform samples, try 1.5 times the mean spacing.
Larger balls can bridge gaps and miss fine details. The optional fourth argument
accepts `maxSeeds` (default Infinity, across all passes) and `seedNeighbors`
(default 100, Infinity for exhaustive pairing within two radii).

To receive incremental results, pass an `onBatch(indices)` callback in the
fourth argument. Each Uint32Array contains up to 4,096 new triangles and owns
its buffer, so it can be transferred to another thread. Concatenating the
batches gives the returned triangle array.

The voxel grid packs positions by cell. The front uses triangle offsets as
directed edge IDs and walks faces in creation order. Each pivot compares
contacts using 2D dot and cross products. A second scan breaks simultaneous
hits using mesh connectivity and vertex IDs. Reconstruction is synchronous
and in memory. For interactive use, run it in a worker.

## Project layout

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

The code follows the conventions of [Autark](https://autarkjs.org/), in plain JavaScript:

- Start each file with a `@module` comment that says what it is for.
- Give a class to anything that holds state, with `#private` members.
- Name numeric constants in `UPPER_CASE`, with a comment that gives the unit or the reason.
- Describe parameters and types with JSDoc. `npm run typecheck` checks those of the library.
- Comment on why, not on what the next line does.

`npm run format` formats the code, and `npm run lint` checks it.

## Verification and speed

Run `npm test` and `npm run bench`. The benchmark skips the Stanford bunny if
the sibling repository's bun_zipper.off is missing and skips the raw scans if
bunny_scans.txt is missing. To compare every index
against Julia with BPA.jl and its dependencies installed, run from this directory
on a little-endian machine.

```sh
refs=$(mktemp -d)
julia --project=../BPA.jl bench/reference.jl "$refs"
npm run bench -- "$refs"
```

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

This port covers reconstruction. BPA.jl's normal estimation, mesh repair,
component filtering, general file converters, and CLI are outside this version.

Based on Bernardini, Mittleman, Rushmeier, Silva and Taubin, _The Ball-Pivoting
Algorithm for Surface Reconstruction_, IEEE TVCG 5(4), 349–359 (1999).
See LICENSE for the original MIT license.
