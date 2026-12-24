/**
 * @module Worker
 * Runs one reconstruction off the main thread, and streams the triangles as they are made.
 *
 * Replies, in order: `normals` if they had to be estimated, any number of `batch`, then
 * `stats`. An `error` ends the job early.
 */
import { reconstruct } from '../index.js';
import { estimateNormals } from './normals.js';

self.onmessage = ({ data: { positions, normals, radii, normalRadius } }) => {
  try {
    if (!normals) {
      const start = performance.now();
      normals = estimateNormals(positions, normalRadius);
      postMessage({ normals, time: performance.now() - start });
    }
    const start = performance.now();
    const { stats } = reconstruct(positions, normals, radii, {
      onBatch: (batch) => postMessage({ batch }, [batch.buffer]),
    });
    postMessage({ stats, time: performance.now() - start });
  } catch (error) {
    postMessage({ error: error.message });
  }
};
