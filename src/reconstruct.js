/**
 * @module Reconstruct
 * The Ball-Pivoting Algorithm: roll a ball over the points, and add a triangle wherever it
 * rests on three of them.
 *
 * Bernardini, Mittleman, Rushmeier, Silva and Taubin, "The Ball-Pivoting Algorithm for
 * Surface Reconstruction", IEEE TVCG 5(4), 1999.
 */
import { Ball } from './ball.js';
import { Front, nextEdge } from './front.js';
import { SeedFinder } from './seeds.js';
import { dotAt, triangleNormal } from './vectors.js';

/** @import { Stats } from './front.js' */

/** Neighbors that are paired to find a seed, unless the caller chooses. */
const DEFAULT_SEED_NEIGHBORS = 100;

/**
 * @typedef {object} Options
 * @property {number} [maxSeeds] - Most components to start, over all passes. Default Infinity.
 * @property {number} [seedNeighbors] - Nearest neighbors to pair when looking for a seed.
 *   Default 100. Infinity tries every pair within two radii.
 * @property {(indices: Uint32Array) => void} [onBatch] - Receives the triangles as they are
 *   made, up to 4,096 at a time. Each array owns its buffer.
 */

/**
 * Reconstruct a triangle mesh from points with outward normals.
 *
 * @param {ArrayLike<number>} positions - Flat xyz triples.
 * @param {ArrayLike<number>} normals - One normal per point, of any length. Points with a
 *   zero normal cannot start a component.
 * @param {number | Iterable<number>} radii - Ball radii in the unit of the points. Each
 *   gets one pass, from small to large.
 * @param {Options} [options]
 * @returns {{ triangles: Uint32Array, stats: Stats }} Three point indices per triangle.
 * @throws {TypeError} If the arrays do not hold matching, finite xyz triples.
 * @throws {RangeError} If a radius or a limit is out of range.
 */
export function reconstruct(
  positions,
  normals,
  radii,
  { maxSeeds = Infinity, seedNeighbors = DEFAULT_SEED_NEIGHBORS, onBatch } = {},
) {
  if (onBatch !== undefined && typeof onBatch !== 'function') throw new TypeError('Expected onBatch to be a function');
  const points = positions instanceof Float64Array ? positions : Float64Array.from(positions);
  const unitNormals = Float64Array.from(normals);
  assertTriples(points, unitNormals);
  const passes = typeof radii === 'number' ? [radii] : Array.from(radii);
  assertRadii(passes);
  assertLimits([maxSeeds, seedNeighbors]);
  normalize(unitNormals);

  const front = new Front(points.length / 3, onBatch);
  const reconstruction = new Reconstruction(points, unitNormals, front, { maxSeeds, seedNeighbors });
  for (const radius of passes.sort((a, b) => a - b)) reconstruction.runPass(radius);
  front.flush();
  return { triangles: front.faces.slice(0, front.length), stats: front.stats };
}

/** Grows one front over the points, with one ball after another. */
class Reconstruction {
  #positions;
  #normals;
  #front;
  #limits;
  #normal = new Float64Array(3);

  /**
   * @param {Float64Array} positions
   * @param {Float64Array} normals - Unit normals, or zero.
   * @param {Front} front
   * @param {{ maxSeeds: number, seedNeighbors: number }} limits
   */
  constructor(positions, normals, front, limits) {
    this.#positions = positions;
    this.#normals = normals;
    this.#front = front;
    this.#limits = limits;
  }

  /**
   * Continue from the edges that smaller balls left open, then start new components.
   *
   * @param {number} radius
   */
  runPass(radius) {
    const front = this.#front;
    const { stats } = front;
    const ball = new Ball(this.#positions, radius);
    const seeds = new SeedFinder({
      positions: this.#positions,
      normals: this.#normals,
      ball,
      front,
      radius,
      maxNeighbors: this.#limits.seedNeighbors,
    });
    const oldLength = front.length;
    const reactivated = this.#reactivate(ball);
    let edge = 0;
    do {
      // Pivoting adds edges to the end, and the loop goes on to visit them.
      for (; edge < front.length; edge++) {
        const triangle = Math.floor(edge / 3);
        if (front.open[edge] && (edge >= oldLength || reactivated.triangles[triangle]))
          this.#pivotOver(ball, edge, 3 * triangle);
      }
    } while (stats.seeds < this.#limits.maxSeeds && seeds.addNext());
    stats.trianglesPerPass.push((front.length - oldLength) / 3);
    stats.reactivatedPerPass.push(reactivated.edgeCount);
  }

  /**
   * Rest the new ball on the triangles that still have open edges. Do this for all of them
   * first, before new triangles close any of those edges.
   *
   * @param {Ball} ball
   */
  #reactivate(ball) {
    const { open, faces, centers, length } = this.#front;
    /** 1 for each triangle that the ball can rest on. */
    const triangles = new Uint8Array(length / 3);
    let edgeCount = 0;
    for (let first = 0; first < length; first += 3) {
      const openEdges = open[first] + open[first + 1] + open[first + 2];
      if (!openEdges || !ball.rest(faces[first], faces[first + 1], faces[first + 2])) continue;
      centers.set(ball.center, first);
      triangles[first / 3] = 1;
      edgeCount += openEdges;
    }
    return { triangles, edgeCount };
  }

  /**
   * Roll the ball over an open edge, and add the triangle where it comes to rest.
   *
   * @param {Ball} ball
   * @param {number} edge
   * @param {number} first - First edge of the same triangle.
   */
  #pivotOver(ball, edge, first) {
    const front = this.#front;
    const i = front.faces[edge];
    const j = front.faces[nextEdge(edge)];
    const opposite = front.faces[nextEdge(nextEdge(edge))];
    front.stats.pivots++;
    const k = ball.pivot(i, j, opposite, front.centers, first, this.#score);
    if (k >= 0 && this.#score(i, k, j)) front.add(i, k, j, ball.center, false);
  }

  /**
   * Rate a possible triangle: 0 if it is not allowed, and otherwise one more than the
   * number of open edges it would close besides the one the ball pivots around.
   *
   * @param {number} i
   * @param {number} k - The point that the ball touches.
   * @param {number} j
   */
  #score = (i, k, j) => {
    const front = this.#front;
    triangleNormal(this.#positions, i, k, j, this.#normal);
    if (dotAt(this.#normals, k, this.#normal) < 0 || front.isInterior(k)) return 0;
    if (front.findEdge(i, k) >= 0 || front.findEdge(k, j) >= 0) return 0;
    return 1 + Number(front.findEdge(k, i) >= 0) + Number(front.findEdge(j, k) >= 0);
  };
}

/**
 * @param {Float64Array} positions
 * @param {Float64Array} normals
 */
function assertTriples(positions, normals) {
  if (
    positions.length % 3 ||
    positions.length !== normals.length ||
    !positions.every(Number.isFinite) ||
    !normals.every(Number.isFinite)
  )
    throw new TypeError('Expected matching flat arrays of finite xyz triples');
}

/** @param {number[]} radii */
function assertRadii(radii) {
  // The algorithm works with squared radii, which can overflow or vanish.
  const isUsable = (/** @type {number} */ radius) =>
    radius > 0 && Number.isFinite(radius) && radius * radius > 0 && Number.isFinite(radius * radius);
  if (!radii.length || !radii.every(isUsable))
    throw new RangeError('Expected positive finite radii with representable squares');
}

/** @param {number[]} limits */
function assertLimits(limits) {
  for (const limit of limits)
    if (limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 0))
      throw new RangeError('Seed limits must be nonnegative integers or Infinity');
}

/**
 * Scale each vector to unit length. Zero vectors stay zero.
 *
 * @param {Float64Array} vectors
 */
function normalize(vectors) {
  for (let i = 0; i < vectors.length; i += 3) {
    const length = Math.hypot(vectors[i], vectors[i + 1], vectors[i + 2]);
    if (!length) continue;
    for (let k = i; k < i + 3; k++) vectors[k] /= length;
  }
}
