/**
 * @module BpaTest
 * Checks whole reconstructions, and the order in which a ball touches points.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { reconstruct } from '../index.js';
import { sphere } from '../fixtures/clouds.js';
import { Ball } from '../src/ball.js';
import { dotAt, triangleNormal } from '../src/vectors.js';

const up = (n) => Array.from({ length: 3 * n }, (_, i) => (i % 3 === 2 ? 1 : 0));

// Count unpaired edges independently and check winding at every face.
function audit(p, n, { triangles: f, stats }) {
  const seen = new Set();
  const d = new Float64Array(3);
  let boundary = 0;
  for (let t = 0; t < f.length; t += 3) {
    const [i, j, k] = f.subarray(t, t + 3);
    triangleNormal(p, i, j, k, d);
    assert.ok(dotAt(n, i, d) > 0);
    for (const [a, b] of [
      [i, j],
      [j, k],
      [k, i],
    ]) {
      assert.ok(!seen.has(a + ',' + b));
      seen.add(a + ',' + b);
      boundary += seen.has(b + ',' + a) ? -1 : 1;
    }
  }
  assert.equal(boundary, stats.boundaryEdges);
}

test('Fibonacci sphere closes with one seed', () => {
  const [p, n, r] = sphere(5000);
  const mesh = reconstruct(p, n, r);
  assert.equal(mesh.triangles.length, 9996 * 3);
  assert.equal(new Set(mesh.triangles).size, 5000);
  assert.equal(mesh.stats.seeds, 1);
  assert.equal(mesh.stats.boundaryEdges, 0);
  audit(p, n, mesh);
});

test('simultaneous contacts on a square lattice', () => {
  const p = [];
  const n = up(32 * 32);
  for (let i = 0; i < 32; i++) for (let j = 0; j < 32; j++) p.push(i, j, 0);
  const mesh = reconstruct(p, n, 1.5);
  assert.equal(mesh.triangles.length, 31 * 31 * 6);
  assert.equal(mesh.stats.boundaryEdges, 124);
  audit(p, n, mesh);
});

test('larger ball reactivates boundary even at seed limit', () => {
  const mesh = reconstruct([0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 1, 0], up(4), [1.5, 0.8], { maxSeeds: 1 });
  assert.deepEqual(mesh.stats.trianglesPerPass, [1, 1]);
  assert.deepEqual(mesh.stats.reactivatedPerPass, [0, 3]);
  assert.deepEqual([...mesh.triangles], [0, 1, 2, 1, 3, 2]);
});

test('sparse voxels with very distant components', () => {
  const p = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  p.push(...p.map((x) => x + 1e8));
  assert.equal(reconstruct(p, up(6), 1).stats.seeds, 2);
  assert.equal(reconstruct(p, up(6), 1, { maxSeeds: 1 }).triangles.length, 3);
});

test('opposite vertex blocks contacts after re-entry', () => {
  // For this triangle the circumcenter is (0,0,0). The ball returns to
  // the opposite point at pi. Add a point at the leading tip near pi.
  const rad = Math.sqrt(0.75);
  for (const delta of [-0.6, 0.6]) {
    const theta = Math.PI + delta;
    const y = -rad * Math.sin(theta) - Math.cos(theta);
    const z = rad * Math.cos(theta) - Math.sin(theta);
    const p = [-0.5, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, y, z];
    const ball = new Ball(p, 1);
    assert.ok(ball.rest(0, 1, 2));
    const start = ball.center.slice();
    assert.equal(
      ball.pivot(0, 1, 2, start, 0, () => 1),
      delta < 0 ? 3 : -1,
    );
  }
});

test('empty, collinear and invalid inputs', () => {
  assert.equal(reconstruct([], [], 1).triangles.length, 0);
  assert.equal(reconstruct([0, 0, 0, 1, 0, 0, 2, 0, 0], up(3), 2).triangles.length, 0);
  assert.throws(() => reconstruct([1, 2, 3], [], 1), TypeError);
  assert.throws(() => reconstruct([NaN, 0, 0], up(1), 1), TypeError);
  for (const r of [[], 0, -1, Infinity, NaN]) assert.throws(() => reconstruct([], [], r), RangeError);
});

test('streamed batches concatenate to the final mesh and own their buffers', () => {
  const batches = [];
  const mesh = reconstruct(...sphere(5000), {
    onBatch(batch) {
      batches.push(structuredClone(batch, { transfer: [batch.buffer] }));
    },
  });
  assert.deepEqual(
    batches.map((b) => b.length / 3),
    [4096, 4096, 1804],
  );
  assert.deepEqual(
    batches.flatMap((b) => [...b]),
    [...mesh.triangles],
  );
});
