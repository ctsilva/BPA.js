/**
 * @module Survey
 * Extracts a small region from a FIELDViewR survey.
 *
 * COPC files store LAZ chunks in an octree. Only the pages and chunks that meet the region
 * are read. The surveys use LAS 1.4 point format 7 and US survey feet.
 */
import { closeSync, openSync, readSync } from 'node:fs';

const METERS_PER_FOOT = 1200 / 3937;
/** Height of the region relative to its width. */
const HEIGHT_SCALE = 0.55;
/** More cells than a region has along one axis, so that cell keys are unique. */
const MAX_CELLS = 4096;

/** Byte offsets in the file: the LAS header, then the COPC info record. */
const HEADER_SIZE = 589;
const HEADER = {
  pointFormat: 104,
  pointSize: 105,
  scale: 131,
  offset: 155,
  signature: 377,
  center: 429,
  halfSize: 453,
  rootPageOffset: 469,
  rootPageSize: 477,
};
/** The other bits of the format byte mark compression. */
const POINT_FORMAT_MASK = 63;
const POINT_FORMAT = 7;

/** Byte offsets in a point record. */
const POINT = { x: 0, y: 4, z: 8, classification: 16, red: 30, green: 32, blue: 34 };
const NOISE_CLASS = 7;

/** Bytes per entry of a hierarchy page, and the offsets in it. */
const ENTRY_SIZE = 32;
const ENTRY = { level: 0, cell: 4, offset: 16, size: 24, pointCount: 28 };
/** Point count of an entry that refers to another page. */
const IS_PAGE = -1;

/**
 * Read the points around a location, at most one per voxel.
 *
 * @param {string} path
 * @param {object} laz - The `laz-perf` module.
 * @param {object} region
 * @param {number[]} region.origin - Center, in the survey's feet.
 * @param {number} region.halfWidth - In meters.
 * @param {number} region.cellSize - Voxel size, in meters.
 * @returns {{ positions: Float32Array, colors: Uint8Array }} Positions in meters from the
 *   origin.
 */
export function crop(path, laz, region) {
  const file = openSync(path, 'r');
  try {
    return new SurveyReader(file, laz, region).read();
  } finally {
    closeSync(file);
  }
}

class SurveyReader {
  #file;
  #laz;
  #origin;
  #cellSize;
  /** Half the region's size along each axis, in meters. */
  #halfSize;
  /** From the file's header. */
  #layout;
  #positions = [];
  /** 16 bits per channel, although some files only use 8. */
  #colors = [];
  #occupied = new Set();

  constructor(file, laz, { origin, halfWidth, cellSize }) {
    this.#file = file;
    this.#laz = laz;
    this.#origin = origin;
    this.#cellSize = cellSize;
    this.#halfSize = [halfWidth, halfWidth, halfWidth * HEIGHT_SCALE];
    this.#layout = this.#readLayout();
  }

  read() {
    const { rootOffset, rootSize } = this.#layout;
    this.#visitPage(rootOffset, rootSize);
    if (!this.#positions.length) throw Error('Empty crop');
    const max = this.#colors.reduce((largest, value) => Math.max(largest, value), 0);
    const shift = max > 255 ? 8 : 0;
    return {
      positions: new Float32Array(this.#positions),
      colors: Uint8Array.from(this.#colors, (value) => value >> shift),
    };
  }

  #readBytes(offset, size) {
    const bytes = Buffer.alloc(size);
    if (readSync(this.#file, bytes, 0, size, offset) !== size) throw Error('Truncated COPC file');
    return bytes;
  }

  #readLayout() {
    const header = this.#readBytes(0, HEADER_SIZE);
    const isCopc = header.toString('ascii', HEADER.signature, HEADER.signature + 4) === 'copc';
    if (!isCopc || (header[HEADER.pointFormat] & POINT_FORMAT_MASK) !== POINT_FORMAT)
      throw Error('Expected FIELDViewR COPC format 7');
    const readVector = (offset) => [0, 8, 16].map((axis) => header.readDoubleLE(offset + axis));
    const halfSize = header.readDoubleLE(HEADER.halfSize);
    return {
      pointSize: header.readUInt16LE(HEADER.pointSize),
      scale: readVector(HEADER.scale),
      /** Relative to the region's origin. */
      offset: readVector(HEADER.offset).map((value, axis) => value - this.#origin[axis]),
      /** Lowest corner and size of the octree. */
      low: readVector(HEADER.center).map((value) => value - halfSize),
      size: 2 * halfSize,
      rootOffset: Number(header.readBigUInt64LE(HEADER.rootPageOffset)),
      rootSize: Number(header.readBigUInt64LE(HEADER.rootPageSize)),
    };
  }

  /** Read the chunks and pages listed in a page, if they meet the region. */
  #visitPage(pageOffset, pageSize) {
    const page = this.#readBytes(pageOffset, pageSize);
    for (let entry = 0; entry < pageSize; entry += ENTRY_SIZE) {
      if (!this.#meetsRegion(page, entry)) continue;
      const offset = Number(page.readBigUInt64LE(entry + ENTRY.offset));
      const size = page.readInt32LE(entry + ENTRY.size);
      const pointCount = page.readInt32LE(entry + ENTRY.pointCount);
      if (pointCount === IS_PAGE) this.#visitPage(offset, size);
      else if (pointCount > 0) this.#readChunk(offset, size, pointCount);
    }
  }

  #meetsRegion(page, entry) {
    const { low, size } = this.#layout;
    const side = size / 2 ** page.readInt32LE(entry + ENTRY.level);
    return this.#origin.every((value, axis) => {
      const cell = page.readInt32LE(entry + ENTRY.cell + 4 * axis);
      const center = low[axis] + (cell + 0.5) * side;
      return Math.abs(center - value) <= side / 2 + this.#halfSize[axis] / METERS_PER_FOOT;
    });
  }

  #readChunk(offset, size, pointCount) {
    const laz = this.#laz;
    const { pointSize } = this.#layout;
    const decoder = new laz.ChunkDecoder();
    const source = laz._malloc(size);
    const target = laz._malloc(pointSize);
    try {
      laz.HEAPU8.set(this.#readBytes(offset, size), source);
      decoder.open(POINT_FORMAT, pointSize, source);
      let view = new DataView(laz.HEAPU8.buffer, target, pointSize);
      for (let i = 0; i < pointCount; i++) {
        decoder.getPoint(target);
        // Decoding can grow the memory, which replaces its buffer.
        if (view.buffer !== laz.HEAPU8.buffer) view = new DataView(laz.HEAPU8.buffer, target, pointSize);
        this.#addPoint(view);
      }
    } finally {
      decoder.delete();
      laz._free(target);
      laz._free(source);
    }
  }

  /** Keep a point if it is in the region and the first in its voxel. */
  #addPoint(view) {
    const { scale, offset } = this.#layout;
    const position = [POINT.x, POINT.y, POINT.z].map(
      (field, axis) => (view.getInt32(field, true) * scale[axis] + offset[axis]) * METERS_PER_FOOT,
    );
    const isInside = position.every((value, axis) => Math.abs(value) <= this.#halfSize[axis]);
    if (!isInside || view.getUint8(POINT.classification) === NOISE_CLASS) return;
    const [x, y, z] = position.map((value) => Math.floor(value / this.#cellSize));
    const key = x + MAX_CELLS * (y + MAX_CELLS * z);
    if (this.#occupied.has(key)) return;
    this.#occupied.add(key);
    this.#positions.push(...position);
    for (const channel of [POINT.red, POINT.green, POINT.blue]) this.#colors.push(view.getUint16(channel, true));
  }
}
