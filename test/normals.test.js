/**
 * @module NormalsTest
 * Checks the normal estimation of the demo.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateNormals } from '../demo/normals.js';

test('estimated normals face the local origin on a tilted plane', () => {
  const p = [];
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) p.push(i, j, i + 2 * j - 4);
  const n = estimateNormals(p, 5);
  for (let i = 0; i < n.length; i += 3) {
    const alignment = (-n[i] - 2 * n[i + 1] + n[i + 2]) / Math.sqrt(6);
    assert.ok(alignment > 0.99999);
  }
});
