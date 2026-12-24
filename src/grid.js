/**
 * @module Grid
 * Finds the points near a position, using cubic cells.
 *
 * Points are stored in cell order, with x varying fastest. Points of one cell stay in
 * input order. The order decides which of several equal candidates is tried first, so
 * changing it changes the mesh.
 */

/** Cells get a direct lookup table up to this many cells, or this many per point.
 * Beyond that, only the occupied cells are numbered. */
const MAX_DENSE_CELLS = 4096;
const MAX_DENSE_CELLS_PER_POINT = 8;

/** Most cells that a query looks at: 3 along each axis. */
const NEIGHBOR_CELLS = 27;

export class Grid {
  /** IDs of the points found by the last `query`. Later queries overwrite them.
   * @type {Uint32Array} */
  found;
  /** Point IDs in cell order.
   * @type {Uint32Array} */
  ids;
  /** Where each cell starts in `ids`. One more entry marks the end of the last cell.
   * @type {Uint32Array} */
  starts;

  /** Coordinates of the points, in the order of `ids`.
   * @type {Float64Array} */
  #points;
  /** Lowest corner of the grid. */
  #origin = [Infinity, Infinity, Infinity];
  /** Number of cells along each axis. */
  #size = [0, 0, 0];
  #cellsPerUnit;
  /** Numbers of the occupied cells, or null if every cell is numbered by its key.
   * @type {Map<number | string, number> | null} */
  #occupied = null;
  /** Cell keys are strings because their numbers would exceed the safe integers. */
  #hasStringKeys;
  /** Start and end in `ids` of the cells around the last position. */
  #ranges = new Uint32Array(2 * NEIGHBOR_CELLS);

  /**
   * @param {ArrayLike<number>} positions - Flat xyz triples.
   * @param {number} cellSize - The largest radius that can be queried.
   */
  constructor(positions, cellSize) {
    this.#cellsPerUnit = 1 / cellSize;
    const count = positions.length / 3;
    const coordinates = this.#measure(positions);
    const [nx, ny, nz] = this.#size;
    const cellCount = nx * ny * nz;
    this.#hasStringKeys = !Number.isSafeInteger(cellCount);
    this.found = new Uint32Array(count);
    this.ids = new Uint32Array(count);
    this.#points = new Float64Array(positions.length);

    const isDense = cellCount <= Math.max(MAX_DENSE_CELLS, MAX_DENSE_CELLS_PER_POINT * count);
    const cells = isDense ? this.#cellKeys(coordinates) : this.#numberOccupied(coordinates);
    this.starts = new Uint32Array((this.#occupied ? this.#occupied.size : cellCount) + 1);
    this.#sort(positions, cells);
  }

  /**
   * Find the points within a distance and store their IDs in `found`.
   *
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @param {number} radius - At most the cell size.
   * @returns {number} How many entries of `found` are valid.
   */
  query(x, y, z, radius) {
    const ranges = this.#ranges;
    const ids = this.ids;
    const points = this.#points;
    const found = this.found;
    const limit = radius * radius;
    const end = this.#findRanges(x, y, z);
    let count = 0;
    for (let r = 0; r < end; r += 2) {
      const last = ranges[r + 1];
      for (let t = ranges[r]; t < last; t++) {
        const dx = points[3 * t] - x;
        const dy = points[3 * t + 1] - y;
        const dz = points[3 * t + 2] - z;
        if (dx * dx + dy * dy + dz * dz <= limit) found[count++] = ids[t];
      }
    }
    return count;
  }

  /**
   * Whether no point lies strictly inside a sphere, other than the three given.
   *
   * @param {ArrayLike<number>} center
   * @param {number} radius - At most the cell size.
   * @param {number} i
   * @param {number} j
   * @param {number} k
   */
  isEmpty(center, radius, i, j, k) {
    const ranges = this.#ranges;
    const ids = this.ids;
    const points = this.#points;
    const x = center[0];
    const y = center[1];
    const z = center[2];
    const limit = radius * radius;
    const end = this.#findRanges(x, y, z);
    for (let r = 0; r < end; r += 2) {
      const last = ranges[r + 1];
      for (let t = ranges[r]; t < last; t++) {
        const dx = points[3 * t] - x;
        const dy = points[3 * t + 1] - y;
        const dz = points[3 * t + 2] - z;
        if (dx * dx + dy * dy + dz * dz < limit && ids[t] !== i && ids[t] !== j && ids[t] !== k) return false;
      }
    }
    return true;
  }

  /**
   * Store the ranges of the cell at a position and of the cells around it.
   *
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @returns {number} How many entries of `#ranges` are valid.
   */
  #findRanges(x, y, z) {
    const starts = this.starts;
    const ranges = this.#ranges;
    const occupied = this.#occupied;
    const size = this.#size;
    const origin = this.#origin;
    const ix = Math.floor((x - origin[0]) * this.#cellsPerUnit);
    const iy = Math.floor((y - origin[1]) * this.#cellsPerUnit);
    const iz = Math.floor((z - origin[2]) * this.#cellsPerUnit);
    let end = 0;
    for (let k = Math.max(0, iz - 1); k <= Math.min(size[2] - 1, iz + 1); k++)
      for (let j = Math.max(0, iy - 1); j <= Math.min(size[1] - 1, iy + 1); j++)
        for (let i = Math.max(0, ix - 1); i <= Math.min(size[0] - 1, ix + 1); i++) {
          const key = this.#key(i, j, k);
          const cell = occupied ? occupied.get(key) : /** @type {number} */ (key);
          if (cell === undefined) continue;
          // Cells next to each other along x are usually also adjacent in memory.
          if (!end || ranges[end - 1] !== starts[cell]) {
            ranges[end] = starts[cell];
            end += 2;
          }
          ranges[end - 1] = starts[cell + 1];
        }
    return end;
  }

  /**
   * Find the extent of the grid, and the cell coordinates of every point.
   *
   * @param {ArrayLike<number>} positions
   */
  #measure(positions) {
    const origin = this.#origin;
    const size = this.#size;
    for (let i = 0; i < positions.length; i++) origin[i % 3] = Math.min(origin[i % 3], positions[i]);
    const coordinates = new Float64Array(positions.length);
    for (let i = 0; i < positions.length; i++) {
      coordinates[i] = Math.floor((positions[i] - origin[i % 3]) * this.#cellsPerUnit);
      size[i % 3] = Math.max(size[i % 3], 1 + coordinates[i]);
    }
    if (!size.every(Number.isSafeInteger)) throw new RangeError('Coordinate range too large for radius');
    return coordinates;
  }

  /**
   * Number every cell of the grid, and return the cell of each point.
   *
   * @param {Float64Array} coordinates
   */
  #cellKeys(coordinates) {
    const cells = new Uint32Array(coordinates.length / 3);
    for (let i = 0; i < cells.length; i++)
      cells[i] = /** @type {number} */ (this.#key(coordinates[3 * i], coordinates[3 * i + 1], coordinates[3 * i + 2]));
    return cells;
  }

  /**
   * Number only the occupied cells, in grid order, and return the cell of each point.
   *
   * @param {Float64Array} coordinates
   */
  #numberOccupied(coordinates) {
    const cells = new Uint32Array(coordinates.length / 3);
    const order = cells.map((_, i) => i);
    order.sort(
      (a, b) =>
        coordinates[3 * a + 2] - coordinates[3 * b + 2] ||
        coordinates[3 * a + 1] - coordinates[3 * b + 1] ||
        coordinates[3 * a] - coordinates[3 * b],
    );
    const occupied = new Map();
    for (const id of order) {
      const key = this.#key(coordinates[3 * id], coordinates[3 * id + 1], coordinates[3 * id + 2]);
      if (!occupied.has(key)) occupied.set(key, occupied.size);
      cells[id] = occupied.get(key);
    }
    this.#occupied = occupied;
    return cells;
  }

  /**
   * Counting sort of the points by cell. Going backward keeps the input order in a cell.
   *
   * @param {ArrayLike<number>} positions
   * @param {Uint32Array} cells
   */
  #sort(positions, cells) {
    const starts = this.starts;
    for (const cell of cells) starts[cell]++;
    for (let cell = 1; cell < starts.length; cell++) starts[cell] += starts[cell - 1];
    for (let i = cells.length - 1; i >= 0; i--) {
      const t = --starts[cells[i]];
      this.ids[t] = i;
      for (let k = 0; k < 3; k++) this.#points[3 * t + k] = positions[3 * i + k];
    }
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {number} z
   */
  #key(x, y, z) {
    return this.#hasStringKeys ? x + ',' + y + ',' + z : x + this.#size[0] * (y + this.#size[1] * z);
  }
}
