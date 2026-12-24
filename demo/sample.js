/**
 * @module Sample
 * Decodes the point clouds that the build embeds in the page, and describes them.
 *
 * Range scans are stored in meters with Y up, but the page shows their radius in
 * millimeters. All other samples use their own unit, with Z up.
 */

const MILLIMETERS_PER_METER = 1000;

/** A count with thousands separators. */
export const formatCount = (count) => count.toLocaleString('en-US');

export class Sample {
  label;
  /** Flat xyz triples. */
  positions;
  /** Null until they are estimated, if the sample has none. */
  normals;
  /** RGB bytes per point, or null. Only the LiDAR samples have them. */
  colors;
  /** Suggested ball radius, in the unit shown on the page. */
  radius;
  hasSecondPass;
  #unit;
  #scanCount;

  /** @param {object} data - One entry of the list written by `scripts/build.mjs`. */
  constructor(data) {
    const NumberArray = data.double ? Float64Array : Float32Array;
    const decodeNumbers = (text) => new NumberArray(decodeBase64(text).buffer);
    this.label = data.label;
    this.positions = decodeNumbers(data.positions);
    this.normals = data.normals ? decodeNumbers(data.normals) : null;
    this.colors = data.colors ? decodeBase64(data.colors) : null;
    this.radius = data.radius;
    this.hasSecondPass = !!data.secondPass;
    this.#unit = data.unit;
    this.#scanCount = data.scans;
  }

  get pointCount() {
    return this.positions.length / 3;
  }

  get isRangeScan() {
    return this.#unit === 'mm';
  }

  get isLidar() {
    return !!this.colors;
  }

  /** Unit of the stored positions, which exports use. */
  get positionUnit() {
    return this.isRangeScan ? 'm' : this.#unit;
  }

  get caption() {
    return `${formatCount(this.pointCount)} points · ${this.#origin()}`;
  }

  get normalSource() {
    if (this.isLidar) return 'Local PCA';
    return this.isRangeScan ? 'From faces' : 'Analytic';
  }

  /** The suggested radius times a factor, in the unit of the positions. */
  ballRadius(factor) {
    return (this.radius * factor) / (this.isRangeScan ? MILLIMETERS_PER_METER : 1);
  }

  /** The suggested radius times a factor, as text. */
  formatRadius(factor) {
    return `${Number((this.radius * factor).toPrecision(3))} ${this.#unit}`;
  }

  #origin() {
    if (this.#scanCount) return `${this.#scanCount} registered scans`;
    if (this.isLidar) return 'Mobile LiDAR';
    return this.isRangeScan ? 'Range scan' : 'Synthetic';
  }
}

function decodeBase64(text) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
  return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
}
