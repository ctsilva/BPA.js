/**
 * @module Scans
 * Reads the registered range scans of the Stanford bunny from the sibling BPA.jl checkout.
 */
import { existsSync, readFileSync } from 'node:fs';
import { bunny } from './clouds.js';

const DIRECTORY = new URL('../../BPA.jl/data/bunny/data/', import.meta.url);
/** Ball radius for the raw scans, in meters. */
const RADIUS = 0.00125;

/**
 * Apply a rigid transform in place. Only positions are translated.
 *
 * @param {Float64Array} points
 * @param {Float64Array} normals
 * @param {number[]} matrix - Row-major 4x4 matrix, as in a Stanford .xf file.
 */
export function align(points, normals, matrix) {
  if (matrix.length !== 16 || !matrix.every(Number.isFinite)) throw Error('Invalid scan transform');
  for (const vectors of [points, normals])
    for (let i = 0; i < vectors.length; i += 3) {
      const [x, y, z] = vectors.subarray(i, i + 3);
      for (let axis = 0; axis < 3; axis++) {
        const [a, b, c, translation] = matrix.slice(4 * axis);
        vectors[i + axis] = a * x + b * y + c * z + (vectors === points ? translation : 0);
      }
    }
}

/** Read all scans in list order and merge them. Returns null if the data is missing. */
export function rawBunny() {
  const list = new URL('bunny_scans.txt', DIRECTORY);
  if (!existsSync(list)) return null;
  const names = readFileSync(list, 'utf8').replace(/#.*/g, '').trim().split(/\s+/);
  const scans = names.map(readScan);
  const points = new Float64Array(scans.reduce((sum, scan) => sum + scan.points.length, 0));
  const normals = new Float64Array(points.length);
  let offset = 0;
  for (const scan of scans) {
    points.set(scan.points, offset);
    normals.set(scan.normals, offset);
    offset += scan.points.length;
  }
  return { points, normals, radius: RADIUS, scans: names.length };
}

function readScan(name) {
  const read = (extension) => readFileSync(new URL(name + extension, DIRECTORY), 'utf8');
  const [points, normals] = bunny(read('.off'));
  align(points, normals, read('.xf').trim().split(/\s+/).map(Number));
  return { points, normals };
}
