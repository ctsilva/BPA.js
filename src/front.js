/**
 * @module Front
 * The growing mesh and its open edges, where the ball can still pivot.
 *
 * Each entry of `faces` also stands for a directed edge, which goes from that point to the
 * next one of the same triangle. An edge is open until a neighboring triangle uses it in
 * the other direction. Visiting edges by index therefore visits them in creation order,
 * which is the queue that the algorithm needs. Closed edges stay, so that no triangle can
 * use them again.
 */

/** Triangles per streamed batch, times three indices. */
const BATCH_LENGTH = 4096 * 3;
/** Entries reserved per point. A closed surface has about two triangles per point. */
const ENTRIES_PER_POINT = 6;
const MIN_ENTRIES = 12;

/**
 * What happened during a reconstruction.
 *
 * @typedef {object} Stats
 * @property {number} seeds - Triangles that started a new component.
 * @property {number} pivots - Edges that the ball was rolled over.
 * @property {number} joins - Triangles added by pivoting.
 * @property {number} glues - Other edges of new triangles that closed an open edge.
 * @property {number} boundaryEdges - Edges that are still open.
 * @property {number[]} trianglesPerPass - One entry per radius, in ascending order.
 * @property {number[]} reactivatedPerPass - Open edges of earlier passes that were retried.
 */

export class Front {
  /** Number of entries in use in `faces`, `centers` and the edge arrays. */
  length = 0;
  /** Point indices, three per triangle. */
  faces;
  /** Center of the ball that made each triangle, as xyz triples. */
  centers;
  /** 1 for each edge without a neighbor. */
  open;
  /** @type {Stats} */
  stats = {
    seeds: 0,
    pivots: 0,
    joins: 0,
    glues: 0,
    boundaryEdges: 0,
    trianglesPerPass: [],
    reactivatedPerPass: [],
  };

  /** Newest edge that starts at each point, or -1. */
  #head;
  /** The previous edge that starts at the same point, or -1. */
  #link;
  /** Number of open edges at each point. */
  #openDegree;
  #onBatch;

  /**
   * @param {number} pointCount
   * @param {(indices: Uint32Array) => void} [onBatch]
   */
  constructor(pointCount, onBatch) {
    const capacity = Math.max(MIN_ENTRIES, ENTRIES_PER_POINT * pointCount);
    this.faces = new Uint32Array(capacity);
    this.centers = new Float64Array(capacity);
    this.open = new Uint8Array(capacity);
    this.#link = new Int32Array(capacity);
    this.#head = new Int32Array(pointCount).fill(-1);
    this.#openDegree = new Int32Array(pointCount);
    this.#onBatch = onBatch;
  }

  /**
   * Whether any triangle uses a point.
   *
   * @param {number} i
   */
  isUsed(i) {
    return this.#head[i] >= 0;
  }

  /**
   * Whether triangles surround a point completely, so that no more can be added there.
   *
   * @param {number} i
   */
  isInterior(i) {
    return this.#head[i] !== -1 && this.#openDegree[i] === 0;
  }

  /**
   * Find the edge from i to j. Returns -1 if there is none.
   *
   * @param {number} i
   * @param {number} j
   */
  findEdge(i, j) {
    for (let edge = this.#head[i]; edge >= 0; edge = this.#link[edge])
      if (this.faces[nextEdge(edge)] === j) return edge;
    return -1;
  }

  /**
   * Add a triangle and connect it to its neighbors.
   *
   * @param {number} i
   * @param {number} j
   * @param {number} k
   * @param {Float64Array} center - Center of the ball that touches the three points.
   * @param {boolean} isSeed - The triangle starts a component. Otherwise the ball pivoted
   *   around the edge from k to i.
   */
  add(i, j, k, center, isSeed) {
    const first = this.length;
    if (first === this.faces.length) this.#grow();
    this.faces[first] = i;
    this.faces[first + 1] = j;
    this.faces[first + 2] = k;
    this.centers.set(center, first);
    this.length += 3;
    // Send a copy, because the front keeps using its own array.
    if (this.#onBatch && this.length % BATCH_LENGTH === 0)
      this.#onBatch(this.faces.slice(this.length - BATCH_LENGTH, this.length));
    if (isSeed) this.stats.seeds++;
    else this.stats.joins++;
    for (let edge = first; edge < first + 3; edge++) {
      const isPivotEdge = !isSeed && edge === first + 2;
      if (this.#connect(edge) && !isPivotEdge) this.stats.glues++;
    }
  }

  /** Send the triangles that did not fill a batch. */
  flush() {
    const rest = this.length % BATCH_LENGTH;
    if (this.#onBatch && rest) this.#onBatch(this.faces.slice(this.length - rest, this.length));
  }

  /**
   * Register a new edge. Returns whether it closed an open edge of another triangle.
   *
   * @param {number} edge
   */
  #connect(edge) {
    const from = this.faces[edge];
    const to = this.faces[nextEdge(edge)];
    const reverse = this.findEdge(to, from);
    this.#link[edge] = this.#head[from];
    this.#head[from] = edge;
    const isClosed = reverse >= 0;
    const change = isClosed ? -1 : 1;
    this.open[isClosed ? reverse : edge] = isClosed ? 0 : 1;
    this.#openDegree[from] += change;
    this.#openDegree[to] += change;
    this.stats.boundaryEdges += change;
    return isClosed;
  }

  #grow() {
    this.faces = doubled(this.faces);
    this.centers = doubled(this.centers);
    this.open = doubled(this.open);
    this.#link = doubled(this.#link);
  }
}

/**
 * The edge that follows in the same triangle.
 *
 * @param {number} edge
 */
export function nextEdge(edge) {
  return edge % 3 === 2 ? edge - 2 : edge + 1;
}

/**
 * Copy an array into one of twice the length.
 *
 * @template {Uint32Array | Int32Array | Uint8Array | Float64Array} T
 * @param {T} array
 * @returns {T}
 */
function doubled(array) {
  const Type = /** @type {new (length: number) => T} */ (array.constructor);
  const copy = new Type(array.length * 2);
  copy.set(array);
  return copy;
}
