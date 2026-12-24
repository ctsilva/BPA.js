/**
 * @module Benchmark
 * Times reconstruction on the sample clouds.
 *
 * Give it a directory written by `reference.jl` to also compare every index with Julia.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bunny, sphere } from '../fixtures/clouds.js';
import { rawBunny } from '../fixtures/scans.js';
import { reconstruct } from '../index.js';

/** Timed runs per input. One more runs first, so that the code is already compiled. */
const TRIALS = 7;
const BYTES_PER_INDEX = 4;

const referenceDirectory = process.argv[2];

function measure(label, args) {
  let mesh = reconstruct(...args);
  const times = [];
  for (let trial = 0; trial < TRIALS; trial++) {
    const start = performance.now();
    mesh = reconstruct(...args);
    times.push(performance.now() - start);
  }
  const median = times.sort((a, b) => a - b)[Math.floor(TRIALS / 2)];
  console.log(label, median.toFixed(2), 'ms', mesh.triangles.length / 3, 'faces', mesh.stats);
  if (referenceDirectory) compare(label, mesh.triangles);
}

function compare(label, triangles) {
  const expected = readFileSync(join(referenceDirectory, label + '.bin'));
  if (Buffer.from(triangles.buffer).equals(expected)) {
    console.log('Exact Julia match');
    return;
  }
  const mismatch = triangles.findIndex((index, i) => {
    const offset = BYTES_PER_INDEX * i;
    return offset >= expected.length || index !== expected.readUInt32LE(offset);
  });
  console.error(label, 'triangle mismatch at index offset', mismatch);
  process.exitCode = 1;
}

for (const count of [5000, 100000]) measure('sphere' + count, sphere(count));

const bunnyFile = new URL('../../BPA.jl/data/bunny/reconstruction/bun_zipper.off', import.meta.url);
if (existsSync(bunnyFile)) measure('bunny', bunny(readFileSync(bunnyFile, 'utf8')));
else console.warn('Skipping bunny (missing ' + bunnyFile + ')');

const raw = rawBunny();
if (raw) measure('bunny-raw', [raw.points, raw.normals, raw.radius]);
