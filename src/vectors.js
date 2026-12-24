/**
 * @module Vectors
 * Vector arithmetic on flat xyz arrays, without allocating.
 */

/**
 * Write the normal of a triangle to `out`. Its length is twice the triangle's area.
 *
 * @param {ArrayLike<number>} positions
 * @param {number} i
 * @param {number} j
 * @param {number} k
 * @param {Float64Array} out
 */
export function triangleNormal(positions, i, j, k, out) {
  const a = 3 * i;
  const b = 3 * j;
  const c = 3 * k;
  const x = positions[b] - positions[a];
  const y = positions[b + 1] - positions[a + 1];
  const z = positions[b + 2] - positions[a + 2];
  const u = positions[c] - positions[a];
  const v = positions[c + 1] - positions[a + 1];
  const w = positions[c + 2] - positions[a + 2];
  out[0] = y * w - z * v;
  out[1] = z * u - x * w;
  out[2] = x * v - y * u;
}

/**
 * Dot product of the vector at `index` with a single vector.
 *
 * @param {ArrayLike<number>} vectors
 * @param {number} index
 * @param {ArrayLike<number>} direction
 */
export function dotAt(vectors, index, direction) {
  return (
    vectors[3 * index] * direction[0] + vectors[3 * index + 1] * direction[1] + vectors[3 * index + 2] * direction[2]
  );
}
