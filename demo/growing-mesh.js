/**
 * @module GrowingMesh
 * Collects the triangles of the current reconstruction while its worker is running.
 */

export class GrowingMesh {
  /** Point indices, three per triangle. Only the first `length` are valid. */
  indices = new Uint32Array(0);
  length = 0;
  #worker = null;
  #workerUrl;

  constructor(workerSource) {
    this.#workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  }

  /** Make room for a new cloud. A closed surface has about two triangles per point. */
  reserve(pointCount) {
    this.indices = new Uint32Array(6 * pointCount);
  }

  /** Stop the current job, if any, and drop its triangles. */
  clear() {
    this.#worker?.terminate();
    this.#worker = null;
    this.length = 0;
  }

  /**
   * Start a job. The handlers are not called again after `clear`.
   *
   * @param {object} request - The message for the worker.
   * @param {object} handlers
   * @param {(normals: Float32Array, time: number) => void} handlers.onNormals
   * @param {(start: number, end: number) => void} handlers.onTriangles - Receives the range
   *   of new entries in `indices`.
   * @param {(stats: object, time: number) => void} handlers.onDone
   * @param {(message: string) => void} handlers.onError
   */
  start(request, { onNormals, onTriangles, onDone, onError }) {
    const worker = new Worker(this.#workerUrl);
    this.#worker = worker;
    worker.onerror = (event) => onError(event.message);
    worker.onmessage = ({ data }) => {
      // A message can still arrive just after its worker was terminated.
      if (worker !== this.#worker) return;
      if (data.normals) onNormals(data.normals, data.time);
      if (data.batch) onTriangles(this.#append(data.batch), this.length);
      if (data.stats) onDone(data.stats, data.time);
      if (data.error) onError(data.error);
      if (data.stats || data.error) worker.terminate();
    };
    worker.postMessage(request);
  }

  /** Returns where the new entries start. */
  #append(batch) {
    const start = this.length;
    const end = start + batch.length;
    if (end > this.indices.length) {
      const larger = new Uint32Array(2 * end);
      larger.set(this.indices);
      this.indices = larger;
    }
    this.indices.set(batch, start);
    this.length = end;
    return start;
  }
}
