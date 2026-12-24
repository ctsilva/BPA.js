/**
 * @module SceneGeometry
 * Converts points and triangles to vertex and index data for the renderer.
 */

/** Numbers per vertex: position, normal and color. */
export const VERTEX_LENGTH = 9;

/** Linear RGB of the floor and the bounding box. */
const GUIDE_COLOR = [0.4, 0.6, 0.8];
/** The floor extends this many times the scene's width and depth from its center. */
const FLOOR_SCALE = 5;
/** Floor lines on each side of the center. */
const FLOOR_LINES = 10;

/** Turn Y-up vectors into Z-up. */
export function toZUp(vectors) {
  const rotated = vectors.slice();
  for (let i = 0; i < vectors.length; i += 3) {
    rotated[i + 1] = -vectors[i + 2];
    rotated[i + 2] = vectors[i + 1];
  }
  return rotated;
}

/** Interleave the points for the vertex buffer. Missing normals are zero, and missing
 * colors white. */
export function cloudVertices(positions, normals, colors) {
  const vertices = new Float32Array((positions.length / 3) * VERTEX_LENGTH);
  for (let i = 0; i < positions.length; i++) {
    const target = VERTEX_LENGTH * Math.floor(i / 3) + (i % 3);
    vertices[target] = positions[i];
    vertices[target + 3] = normals?.[i] ?? 0;
    vertices[target + 6] = (colors?.[i] ?? 255) / 255;
  }
  return vertices;
}

/** The bounding box, and the sphere around it. */
export function boundsOf(positions) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    low[i % 3] = Math.min(low[i % 3], positions[i]);
    high[i % 3] = Math.max(high[i % 3], positions[i]);
  }
  return {
    low,
    high,
    center: low.map((value, k) => (high[k] + value) / 2),
    radius: Math.hypot(...high.map((value, k) => value - low[k])) / 2,
  };
}

/** Lines for the bounding box, followed by a floor of 20 by 20 cells under it. The style
 * follows Comba BSP Explorer. */
export function guideLines({ low, high, center }) {
  const data = [];
  const addPoint = (x, y, z) => data.push(x, y, z, 0, 0, 0, ...GUIDE_COLOR);

  // Each corner is a bit mask with one bit per axis. Edges go from an unset bit to a set one.
  for (let axis = 0; axis < 3; axis++)
    for (let corner = 0; corner < 8; corner++) {
      if (corner & (1 << axis)) continue;
      const point = low.map((value, k) => (corner & (1 << k) ? high[k] : value));
      addPoint(...point);
      point[axis] = high[axis];
      addPoint(...point);
    }
  const boxCount = data.length / VERTEX_LENGTH;

  const [cx, cy] = center;
  const width = FLOOR_SCALE * (high[0] - low[0]);
  const depth = FLOOR_SCALE * (high[1] - low[1]);
  for (let i = -FLOOR_LINES; i <= FLOOR_LINES; i++) {
    const x = cx + (width * i) / FLOOR_LINES;
    const y = cy + (depth * i) / FLOOR_LINES;
    addPoint(x, cy - depth, low[2]);
    addPoint(x, cy + depth, low[2]);
    addPoint(cx - width, y, low[2]);
    addPoint(cx + width, y, low[2]);
  }
  return { vertices: new Float32Array(data), boxCount, floorCount: data.length / VERTEX_LENGTH - boxCount };
}

/** The three sides of each triangle, as line indices. */
export function triangleEdges(indices) {
  const edges = new Uint32Array(2 * indices.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
    edges.set([a, b, b, c, c, a], 2 * i);
  }
  return edges;
}
