/**
 * @module Seeds
 * Finds triangles where a new component of the mesh can start.
 */
import { dotAt, triangleNormal } from './vectors.js';

/** @import { Ball } from './ball.js' */
/** @import { Front } from './front.js' */

/**
 * Visits each grid cell once per pass. A cell is skipped if the mesh already reaches it.
 * Otherwise its outermost point is tried with pairs of its neighbors.
 */
export class SeedFinder {
  #positions;
  #normals;
  #ball;
  #front;
  #radius;
  #maxNeighbors;
  /** The next cell to visit. */
  #cell = 0;
  #normal = new Float64Array(3);

  /**
   * @param {object} options
   * @param {Float64Array} options.positions
   * @param {Float64Array} options.normals - Unit normals, or zero.
   * @param {Ball} options.ball
   * @param {Front} options.front
   * @param {number} options.radius - Radius of the ball.
   * @param {number} options.maxNeighbors - How many of the nearest neighbors to pair.
   */
  constructor({ positions, normals, ball, front, radius, maxNeighbors }) {
    this.#positions = positions;
    this.#normals = normals;
    this.#ball = ball;
    this.#front = front;
    this.#radius = radius;
    this.#maxNeighbors = maxNeighbors;
  }

  /** Add the next seed triangle to the front. Returns false when no cells are left. */
  addNext() {
    const { starts, ids } = this.#ball.grid;
    while (this.#cell < starts.length - 1) {
      const points = ids.subarray(starts[this.#cell], starts[this.#cell + 1]);
      this.#cell++;
      if (!points.length || points.some((i) => this.#front.isUsed(i))) continue;
      if (this.#addAt(this.#outermost(points))) return true;
    }
    return false;
  }

  /**
   * The point farthest along the summed normal of its cell. An outer point is less likely
   * to have others in the way of the ball.
   *
   * @param {Uint32Array} points
   */
  #outermost(points) {
    const [x, y, z] = sumAt(this.#positions, points).map((sum) => sum / points.length);
    const [u, v, w] = sumAt(this.#normals, points);
    let best = points[0];
    let bestHeight = -Infinity;
    for (const i of points) {
      const a = 3 * i;
      const height = (this.#positions[a] - x) * u + (this.#positions[a + 1] - y) * v + (this.#positions[a + 2] - z) * w;
      if (height <= bestHeight) continue;
      bestHeight = height;
      best = i;
    }
    return best;
  }

  /**
   * Try to add a triangle at an unused point, starting with its nearest neighbors.
   *
   * @param {number} i
   */
  #addAt(i) {
    const neighbors = this.#nearest(i);
    for (const [n, a] of neighbors.entries())
      for (const b of neighbors.slice(n + 1)) {
        const side = this.#sideOf(i, a, b);
        if (!side) continue;
        // Order the points so that the triangle faces the same way as their normals.
        const [j, k] = side > 0 ? [a, b] : [b, a];
        // Point i is unused, so of the three edges only j to k can already exist.
        if (this.#front.findEdge(j, k) >= 0 || !this.#ball.rest(i, j, k)) continue;
        this.#front.add(i, j, k, this.#ball.center, true);
        return true;
      }
    return false;
  }

  /**
   * The points around i that can still take a triangle, nearest first.
   *
   * @param {number} i
   */
  #nearest(i) {
    const positions = this.#positions;
    const { grid } = this.#ball;
    const x = positions[3 * i];
    const y = positions[3 * i + 1];
    const z = positions[3 * i + 2];
    const count = grid.query(x, y, z, 2 * this.#radius);
    const candidates = [];
    for (const j of grid.found.subarray(0, count)) {
      if (j === i || this.#front.isInterior(j)) continue;
      const distance = (positions[3 * j] - x) ** 2 + (positions[3 * j + 1] - y) ** 2 + (positions[3 * j + 2] - z) ** 2;
      candidates.push({ j, distance });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    return candidates.slice(0, this.#maxNeighbors).map(({ j }) => j);
  }

  /**
   * Compare a triangle's normal with those of its points. Returns 1 if all agree, -1 if
   * all are opposite, and 0 otherwise.
   *
   * @param {number} i
   * @param {number} j
   * @param {number} k
   */
  #sideOf(i, j, k) {
    const normals = this.#normals;
    triangleNormal(this.#positions, i, j, k, this.#normal);
    const u = dotAt(normals, i, this.#normal);
    const v = dotAt(normals, j, this.#normal);
    const w = dotAt(normals, k, this.#normal);
    if (u > 0 && v > 0 && w > 0) return 1;
    return u < 0 && v < 0 && w < 0 ? -1 : 0;
  }
}

/**
 * Sum of the vectors with the given indices.
 *
 * @param {Float64Array} vectors
 * @param {Uint32Array} indices
 */
function sumAt(vectors, indices) {
  const sum = [0, 0, 0];
  for (const i of indices) for (let k = 0; k < 3; k++) sum[k] += vectors[3 * i + k];
  return sum;
}
