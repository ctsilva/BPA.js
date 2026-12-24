/**
 * @module Ball
 * A ball of fixed radius that rests on triangles and pivots around their edges.
 */
import { Grid } from './grid.js';
import { Trajectory, isBefore, isSimultaneous } from './trajectory.js';

/** Squared sine below which two edges of a triangle count as parallel. */
const MIN_SQUARED_SINE = 1e-20;
/** Shrinks the ball when looking for points inside, so that points on its surface do not
 * count. */
const EMPTY_SCALE = 1 - 1e-9;
/** Enlarges the search around an edge, so that rounding cannot hide a contact. */
const SEARCH_SCALE = 1 + 1e-8;

export class Ball {
  /** Center after the last successful `rest` or `pivot`. */
  center = new Float64Array(3);
  /** The points, in cells as wide as the ball.
   * @type {Grid} */
  grid;
  #positions;
  #radius;
  #trajectory = new Trajectory();

  /**
   * @param {ArrayLike<number>} positions - Flat xyz triples.
   * @param {number} radius
   */
  constructor(positions, radius) {
    this.#positions = positions;
    this.#radius = radius;
    this.grid = new Grid(positions, 2 * radius);
  }

  /**
   * Try to rest the ball on a triangle, on the side its normal points to.
   *
   * @param {number} i
   * @param {number} j
   * @param {number} k
   * @returns {boolean} False if the ball does not fit or would contain another point.
   */
  rest(i, j, k) {
    const positions = this.#positions;
    const center = this.center;
    const a = 3 * i;
    const b = 3 * j;
    const c = 3 * k;
    const x = positions[b] - positions[a];
    const y = positions[b + 1] - positions[a + 1];
    const z = positions[b + 2] - positions[a + 2];
    const u = positions[c] - positions[a];
    const v = positions[c + 1] - positions[a + 1];
    const w = positions[c + 2] - positions[a + 2];
    const nx = y * w - z * v;
    const ny = z * u - x * w;
    const nz = x * v - y * u;
    const nn = nx * nx + ny * ny + nz * nz;
    const ab = x * x + y * y + z * z;
    const ac = u * u + v * v + w * w;
    if (!(nn > MIN_SQUARED_SINE * ab * ac)) return false;

    // Go from i to the circumcenter, then up until the ball touches all three points.
    const dx = ((ny * z - nz * y) * ac + (v * nz - w * ny) * ab) / (2 * nn);
    const dy = ((nz * x - nx * z) * ac + (w * nx - u * nz) * ab) / (2 * nn);
    const dz = ((nx * y - ny * x) * ac + (u * ny - v * nx) * ab) / (2 * nn);
    const squaredHeight = this.#radius * this.#radius - (dx * dx + dy * dy + dz * dz);
    if (squaredHeight < 0) return false;
    const height = Math.sqrt(squaredHeight / nn);
    center[0] = positions[a] + dx + height * nx;
    center[1] = positions[a + 1] + dy + height * ny;
    center[2] = positions[a + 2] + dz + height * nz;
    return this.grid.isEmpty(center, this.#radius * EMPTY_SCALE, i, j, k);
  }

  /**
   * Roll the ball over the edge from i to j until it touches another point.
   *
   * @param {number} i
   * @param {number} j
   * @param {number} opposite - The third point of the triangle that the ball rests on.
   * @param {ArrayLike<number>} centers - Holds the center of the ball on that triangle.
   * @param {number} offset - Where that center begins in `centers`.
   * @param {(i: number, k: number, j: number) => number} score - Rates a new triangle, to
   *   choose between points that the ball touches at the same time. Not negative.
   * @returns {number} The point, or -1 if the ball rolls back onto the same triangle.
   */
  pivot(i, j, opposite, centers, offset, score) {
    const trajectory = this.#trajectory;
    if (!trajectory.start(this.#positions, i, j, centers, offset)) return -1;
    const reach = Math.min(2 * this.#radius, (trajectory.radius + this.#radius) * SEARCH_SCALE);
    const nearby = this.grid.query(trajectory.mx, trajectory.my, trajectory.mz, reach);
    const count = trajectory.findContacts(this.#positions, this.grid.found, nearby, this.#radius);

    const { touched, contacts, radius } = trajectory;
    let first = -1;
    let x = 0;
    let y = 0;
    let isTied = false;
    for (let t = 0; t < count; t++) {
      const k = touched[t];
      // The opposite point takes part, because it can block the ball at the end of a turn.
      if (k === i || k === j) continue;
      const contactX = contacts[2 * t];
      const contactY = contacts[2 * t + 1];
      const isTie = isSimultaneous(contactX, contactY, x, y, radius);
      if (isTie) isTied = true;
      if (first !== -1 && !isBefore(contactX, contactY, x, y)) continue;
      if (!isTie) isTied = false;
      first = k;
      x = contactX;
      y = contactY;
    }
    if (isTied) return this.#breakTie(i, j, opposite, count, first, x, y, score);
    if (first === opposite || first < 0) return -1;
    trajectory.write(x, y, this.center);
    return first;
  }

  /**
   * Choose the best rated of the points that the ball touches first. The lowest ID wins
   * among equals.
   *
   * @param {number} i
   * @param {number} j
   * @param {number} opposite
   * @param {number} count - How many points the ball touches.
   * @param {number} first - One of the points touched first.
   * @param {number} x - Position of that contact.
   * @param {number} y
   * @param {(i: number, k: number, j: number) => number} score
   */
  #breakTie(i, j, opposite, count, first, x, y, score) {
    const { touched, contacts, radius } = this.#trajectory;
    let best = first;
    let bestScore = -1;
    for (let t = 0; t < count; t++) {
      const k = touched[t];
      if (k === i || k === j || k === opposite) continue;
      const contactX = contacts[2 * t];
      const contactY = contacts[2 * t + 1];
      if (!isSimultaneous(contactX, contactY, x, y, radius) && !isBefore(contactX, contactY, x, y)) continue;
      const value = score(i, k, j);
      if (value < bestScore || (value === bestScore && k >= best)) continue;
      bestScore = value;
      best = k;
      x = contactX;
      y = contactY;
    }
    if (best === opposite) return -1;
    this.#trajectory.write(x, y, this.center);
    return best;
  }
}
