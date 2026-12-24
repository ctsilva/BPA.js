// Draws points, triangles, their edges, and the guides (floor and bounding box).
// Colors are in the canvas's own color space.

// Must match the order in Renderer.writeFrame.
struct Frame {
  // Rows of the view matrix. The scene is in front of the eye along -eye.
  right: vec4f,
  up: vec4f,
  eye: vec4f,
  // Projection scale in x and y.
  scale: vec2f,
  // 1 if the floor is visible.
  floor: f32,
  // Half the width of a point in clip space. Negative if the points lie on a mesh.
  pointWidth: f32,
  // One of the palettes below.
  palette: f32,
  // Maps z to elevation in [0, 1].
  elevationScale: f32,
  elevationOffset: f32,
  pointHeight: f32,
  // Distance from the eye to the scene's center.
  distance: f32,
  near: f32,
  // far / (far - near)
  depthScale: f32,
  // 1 to interpolate vertex normals.
  smoothShading: f32,
}
@group(0) @binding(0) var<uniform> frame: Frame;

const PALETTE_NEUTRAL = 0.;
const PALETTE_ELEVATION = 1.;
const PALETTE_SCAN = 2.;

const SURFACE = vec3f(.7, .72, .78);
const LOW = vec3f(.19, .36, .78);
const MIDDLE = vec3f(.20, .81, .76);
const HIGH = vec3f(1., .63, .22);
const POINT = vec3f(.18, .22, .31);
const POINT_ON_MESH = vec3f(.83, .19, .12);
const EDGE = vec3f(.16, .2, .29);
// Edges of colored surfaces are a darker shade of the surface.
const EDGE_SHADE = .75;
// The bounding box, while the floor is hidden.
const BOX_ALONE = vec3f(.3, .35, .4);

// In view space, from the upper left and behind the viewer.
const LIGHT = vec3f(-.4, .6, 1.);
const AMBIENT = .35;
// Moves points toward the viewer, so that the surface does not hide them.
const POINT_BIAS = .000002;

struct Input {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
}

struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(perspective, centroid) normal: vec3f,
  @location(1) @interpolate(perspective, centroid) color: vec3f,
  // Position on a point's square, from -1 to 1.
  @location(2) uv: vec2f,
  @location(3) view: vec3f,
}

fn elevationColor(z: f32) -> vec3f {
  let h = clamp(z * frame.elevationScale + frame.elevationOffset, 0., 1.);
  return mix(mix(LOW, MIDDLE, smoothstep(0., .5, h)), HIGH, smoothstep(.5, 1., h));
}

fn project(v: Input) -> Varyings {
  var o: Varyings;
  let p = vec4f(v.position, 1);
  o.view = vec3f(dot(frame.right, p), dot(frame.up, p), dot(frame.eye, p));
  let depth = frame.distance - o.view.z;
  o.position = vec4f(o.view.xy * frame.scale, (depth - frame.near) * frame.depthScale, depth);
  o.normal = vec3f(dot(frame.right.xyz, v.normal), dot(frame.up.xyz, v.normal), dot(frame.eye.xyz, v.normal));
  o.color = SURFACE;
  if (frame.palette == PALETTE_ELEVATION) { o.color = elevationColor(v.position.z); }
  if (frame.palette == PALETTE_SCAN) { o.color = v.color; }
  o.uv = vec2f(0);
  return o;
}

@vertex fn surfaceVertex(v: Input) -> Varyings {
  return project(v);
}

@vertex fn guideVertex(v: Input) -> Varyings {
  var o = project(v);
  o.color = v.color;
  return o;
}

// Each point is an instance: a square with four corners, cut to a disc below.
@vertex fn pointVertex(v: Input, @builtin(vertex_index) corner: u32) -> Varyings {
  var o = project(v);
  o.uv = vec2f(f32(corner & 1u), f32(corner >> 1u)) * 2. - 1.;
  o.position.x += o.uv.x * abs(frame.pointWidth) * o.position.w;
  o.position.y += o.uv.y * frame.pointHeight * o.position.w;
  o.position.z -= POINT_BIAS * o.position.w;
  return o;
}

@fragment fn surfaceColor(o: Varyings) -> @location(0) vec4f {
  // View-space derivatives give one face normal without expanding indexed triangles.
  let face = cross(dpdx(o.view), dpdy(o.view));
  let raw = select(face, o.normal, frame.smoothShading > 0. && dot(o.normal, o.normal) > 0.);
  let n = raw * inverseSqrt(max(1e-30, dot(raw, raw)));
  // Light both sides, because open surfaces show their back.
  let diffuse = abs(dot(n, normalize(LIGHT)));
  return vec4f(o.color * (AMBIENT + (1. - AMBIENT) * diffuse), 1);
}

@fragment fn edgeColor(o: Varyings) -> @location(0) vec4f {
  return vec4f(select(o.color * EDGE_SHADE, EDGE, frame.palette == PALETTE_NEUTRAL), 1);
}

@fragment fn pointColor(o: Varyings) -> @location(0) vec4f {
  if (dot(o.uv, o.uv) > 1.) { discard; }
  let color = select(o.color, POINT, frame.palette == PALETTE_NEUTRAL);
  return vec4f(select(color, POINT_ON_MESH, frame.pointWidth < 0.), 1);
}

@fragment fn guideColor(o: Varyings) -> @location(0) vec4f {
  return vec4f(select(BOX_ALONE, o.color, frame.floor > 0.), 1);
}
