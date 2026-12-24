/**
 * @module ScansTest
 * Checks the transforms of the raw bunny scans.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { align } from '../fixtures/scans.js';

test('row-major scan alignment rotates normals and translates only positions', () => {
  const p = new Float64Array([1, 2, 3, 4, 5, 6]);
  const n = new Float64Array([1, 0, 0, 0, 0, 0]);
  align(p, n, [0, -1, 0, 10, 1, 0, 0, 20, 0, 0, 1, 30, 0, 0, 0, 1]);
  assert.deepEqual([...p], [8, 21, 33, 5, 24, 36]);
  assert.deepEqual([...n], [0, 1, 0, 0, 0, 0]);
});
