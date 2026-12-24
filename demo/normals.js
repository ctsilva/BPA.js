/**
 * @module Normals
 * Estimates the normals of a scan that has none, from the points around each point.
 */
import { Grid } from '../src/grid.js';

/** Fewest neighbors, including the point itself, that define a plane. Points with fewer
 * keep a zero normal. */
const MIN_NEIGHBORS = 4;
/** A few sweeps are enough for a 3x3 matrix. The limit only guards against rounding. */
const MAX_ROTATIONS = 12;
/** Off-diagonal entries below this count as zero, in squared units of the points. */
const DIAGONAL_TOLERANCE = 1e-14;

/**
 * Fit a plane around each point. Its normal faces the origin, where the scanner was.
 *
 * @param {ArrayLike<number>} positions - Flat xyz triples.
 * @param {number} radius - Distance to the neighbors that define the plane.
 * @returns {Float32Array}
 */
export function estimateNormals(positions, radius) {
  const grid = new Grid(positions, radius);
  const normals = new Float32Array(positions.length);
  const covariance = new Float64Array(9);
  const vectors = new Float64Array(9);
  for (let i = 0; i < positions.length; i += 3) {
    const count = grid.query(positions[i], positions[i + 1], positions[i + 2], radius);
    if (count < MIN_NEIGHBORS) continue;
    const [x, y, z] = computeCovariance(positions, grid.found.subarray(0, count), covariance);
    // Points vary least across the plane.
    const k = smallestEigenvector(covariance, vectors);
    const isFacingAway = vectors[k] * x + vectors[k + 3] * y + vectors[k + 6] * z > 0;
    const sign = isFacingAway ? -1 : 1;
    for (let axis = 0; axis < 3; axis++) normals[i + axis] = sign * vectors[k + 3 * axis];
  }
  return normals;
}

/**
 * Write the covariance matrix of some points, times their number. Returns the sum of the
 * points.
 *
 * @param {ArrayLike<number>} positions
 * @param {Uint32Array} indices
 * @param {Float64Array} matrix
 */
function computeCovariance(positions, indices, matrix) {
  let x = 0;
  let y = 0;
  let z = 0;
  matrix.fill(0);
  for (const index of indices) {
    const u = positions[3 * index];
    const v = positions[3 * index + 1];
    const w = positions[3 * index + 2];
    x += u;
    y += v;
    z += w;
    matrix[0] += u * u;
    matrix[1] += u * v;
    matrix[2] += u * w;
    matrix[4] += v * v;
    matrix[5] += v * w;
    matrix[8] += w * w;
  }
  const count = indices.length;
  matrix[0] -= (x * x) / count;
  matrix[4] -= (y * y) / count;
  matrix[8] -= (z * z) / count;
  matrix[3] = matrix[1] -= (x * y) / count;
  matrix[6] = matrix[2] -= (x * z) / count;
  matrix[7] = matrix[5] -= (y * z) / count;
  return [x, y, z];
}

/**
 * Diagonalize a symmetric 3x3 matrix with Jacobi rotations, which overwrites it.
 *
 * @param {Float64Array} matrix
 * @param {Float64Array} vectors - Receives the eigenvectors as columns.
 * @returns {number} The column with the smallest eigenvalue.
 */
function smallestEigenvector(matrix, vectors) {
  vectors.fill(0);
  vectors[0] = vectors[4] = vectors[8] = 1;
  for (let step = 0; step < MAX_ROTATIONS; step++) {
    // Remove the largest entry off the diagonal.
    let i = 0;
    let j = 1;
    if (Math.abs(matrix[2]) > Math.abs(matrix[1])) j = 2;
    if (Math.abs(matrix[5]) > Math.abs(matrix[j])) {
      i = 1;
      j = 2;
    }
    if (Math.abs(matrix[3 * i + j]) < DIAGONAL_TOLERANCE) break;
    rotate(matrix, vectors, i, j);
  }
  const smaller = matrix[0] < matrix[4] ? 0 : 1;
  return matrix[8] < matrix[4 * smaller] ? 2 : smaller;
}

/**
 * Rotate axes i and j so that their shared entry becomes zero.
 *
 * @param {Float64Array} matrix
 * @param {Float64Array} vectors
 * @param {number} i
 * @param {number} j
 */
function rotate(matrix, vectors, i, j) {
  const shared = matrix[3 * i + j];
  const tau = (matrix[4 * j] - matrix[4 * i]) / (2 * shared);
  const tangent = (tau < 0 ? -1 : 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
  const cosine = 1 / Math.sqrt(1 + tangent * tangent);
  const sine = tangent * cosine;
  matrix[4 * i] -= tangent * shared;
  matrix[4 * j] += tangent * shared;
  matrix[3 * i + j] = matrix[3 * j + i] = 0;
  const k = 3 - i - j;
  const x = matrix[3 * k + i];
  const y = matrix[3 * k + j];
  matrix[3 * k + i] = matrix[3 * i + k] = cosine * x - sine * y;
  matrix[3 * k + j] = matrix[3 * j + k] = sine * x + cosine * y;
  for (let row = 0; row < 9; row += 3) {
    const u = vectors[row + i];
    const v = vectors[row + j];
    vectors[row + i] = cosine * u - sine * v;
    vectors[row + j] = sine * u + cosine * v;
  }
}
