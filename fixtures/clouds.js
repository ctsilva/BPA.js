/**
 * @module Clouds
 * Sample clouds for the tests, the benchmark and the demo. Each is returned as the
 * arguments for `reconstruct`: positions, normals and radii.
 */
import { triangleNormal } from '../src/vectors.js';

/** Turn between consecutive points of a Fibonacci sphere, in radians. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Ball radius for the sphere, relative to the mean distance between its points. */
const RADIUS_PER_SPACING = 1.5;
/** Ball radii for the zippered bunny, in meters. */
const BUNNY_RADII = [0.002, 0.004];
/** Entries before the first vertex: OFF, and the numbers of vertices, faces and edges. */
const OFF_HEADER_LENGTH = 4;

/** Evenly spread points on the unit sphere. The normals are the positions. */
export function sphere(count) {
  const positions = new Float64Array(3 * count);
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const ringRadius = Math.sqrt(1 - y * y);
    positions[3 * i] = ringRadius * Math.cos(i * GOLDEN_ANGLE);
    positions[3 * i + 1] = y;
    positions[3 * i + 2] = ringRadius * Math.sin(i * GOLDEN_ANGLE);
  }
  const spacing = Math.sqrt((4 * Math.PI) / count);
  return [positions, positions, RADIUS_PER_SPACING * spacing];
}

/**
 * Read the reference bunny, a plain triangular OFF file. Its faces only serve to derive
 * vertex normals, weighted by area.
 */
export function bunny(text) {
  const tokens = text.trim().split(/\s+/);
  const vertexCount = Number(tokens[1]);
  const faceCount = Number(tokens[2]);
  const firstFace = OFF_HEADER_LENGTH + 3 * vertexCount;
  if (tokens[0] !== 'OFF' || tokens.length !== firstFace + 4 * faceCount) throw Error('Unexpected bunny OFF format');
  const positions = Float64Array.from(tokens.slice(OFF_HEADER_LENGTH, firstFace), Number);
  const normals = new Float64Array(positions.length);
  const normal = new Float64Array(3);
  // Each face is its number of corners, 3, and then their indices.
  for (let t = firstFace; t < tokens.length; t += 4) {
    const corners = tokens.slice(t + 1, t + 4).map(Number);
    triangleNormal(positions, ...corners, normal);
    for (const corner of corners) for (let axis = 0; axis < 3; axis++) normals[3 * corner + axis] += normal[axis];
  }
  return [positions, normals, BUNNY_RADII];
}
