/**
 * @module Trajectory
 * The circle that the center of a ball follows when it pivots around an edge.
 *
 * Positions on the circle are 2D vectors in the plane perpendicular to the edge, relative
 * to the edge's midpoint. The first axis points to where the ball starts, and the second
 * points where it moves first. The angle therefore starts at zero and grows to a full
 * turn. Angles are only compared, using dot and cross products, and never computed.
 */

/** Shortest usable distance from the edge to the ball's center, relative to the edge's
 * length. Below this, the start direction is only rounding error. */
const MIN_CIRCLE_RADIUS = 1e-12;
/** Points closer to the edge's axis than this fraction of the ball's radius are skipped.
 * The ball keeps the same distance to them during the whole turn. */
const MIN_AXIS_DISTANCE = 1e-12;
/** How far the cosine of a contact angle may exceed 1 through rounding. */
const COSINE_SLACK = 1e-9;
/** A contact within this angle of the start, in radians, counts as being at the start. */
const START_ANGLE = 1e-6;
/** Contacts within this angle of each other, in radians, are simultaneous. */
const TIE_ANGLE = 1e-7;
/** Contacts to make room for at first. */
const MIN_CAPACITY = 256;

export class Trajectory {
  /** Radius of the circle. */
  radius = 0;
  /** Midpoint of the edge, the center of the circle. */
  mx = 0;
  my = 0;
  mz = 0;
  /** The points that the last `findContacts` found, and where the ball touches each one, as
   * xy pairs. */
  touched = new Uint32Array(MIN_CAPACITY);
  contacts = new Float64Array(2 * MIN_CAPACITY);

  /** Unit vector from the midpoint to the start. */
  #ux = 0;
  #uy = 0;
  #uz = 0;
  /** Unit vector in the direction of the first movement. */
  #vx = 0;
  #vy = 0;
  #vz = 0;

  /**
   * Start a turn around the edge from i to j.
   *
   * @param {ArrayLike<number>} positions
   * @param {number} i
   * @param {number} j
   * @param {ArrayLike<number>} centers - Holds the ball's starting center.
   * @param {number} offset - Where that center begins in `centers`.
   * @returns {boolean} False if the edge or the circle is degenerate.
   */
  start(positions, i, j, centers, offset) {
    const a = 3 * i;
    const b = 3 * j;
    this.mx = (positions[a] + positions[b]) / 2;
    this.my = (positions[a + 1] + positions[b + 1]) / 2;
    this.mz = (positions[a + 2] + positions[b + 2]) / 2;
    let ax = positions[b] - positions[a];
    let ay = positions[b + 1] - positions[a + 1];
    let az = positions[b + 2] - positions[a + 2];
    const length = Math.sqrt(ax * ax + ay * ay + az * az);
    if (!length) return false;
    ax /= length;
    ay /= length;
    az /= length;

    // Remove the part along the edge, which only comes from rounding.
    let ux = centers[offset] - this.mx;
    let uy = centers[offset + 1] - this.my;
    let uz = centers[offset + 2] - this.mz;
    const drift = ax * ux + ay * uy + az * uz;
    ux -= ax * drift;
    uy -= ay * drift;
    uz -= az * drift;
    const radius = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (!(radius > MIN_CIRCLE_RADIUS * length)) return false;
    ux /= radius;
    uy /= radius;
    uz /= radius;

    this.radius = radius;
    this.#ux = ux;
    this.#uy = uy;
    this.#uz = uz;
    this.#vx = ay * uz - az * uy;
    this.#vy = az * ux - ax * uz;
    this.#vz = ax * uy - ay * ux;
    return true;
  }

  /**
   * Find where the ball first touches each point, and store it in `touched` and `contacts`.
   * Points that it never touches, or only leaves at the start, are left out.
   *
   * This handles all points in one loop because it takes most of the time of a
   * reconstruction. One call per point was about 10% slower.
   *
   * @param {ArrayLike<number>} positions
   * @param {Uint32Array} points - Candidates, in any order. The order is kept.
   * @param {number} count - How many entries of `points` are valid.
   * @param {number} ballRadius
   * @returns {number} How many points the ball touches.
   */
  findContacts(positions, points, count, ballRadius) {
    this.#reserve(count);
    const { touched, contacts, radius, mx, my, mz } = this;
    const ux = this.#ux;
    const uy = this.#uy;
    const uz = this.#uz;
    const vx = this.#vx;
    const vy = this.#vy;
    const vz = this.#vz;
    let found = 0;
    for (let t = 0; t < count; t++) {
      const k = points[t];
      const x = positions[3 * k] - mx;
      const y = positions[3 * k + 1] - my;
      const z = positions[3 * k + 2] - mz;
      const du = x * ux + y * uy + z * uz;
      const dv = x * vx + y * vy + z * vz;
      const distance = Math.sqrt(du * du + dv * dv);
      if (distance <= MIN_AXIS_DISTANCE * ballRadius) continue;
      const reach = (radius * radius + (x * x + y * y + z * z) - ballRadius * ballRadius) / (2 * radius) / distance;
      if (Math.abs(reach) > 1 + COSINE_SLACK) continue;

      // The ball touches the point twice, at the same angle on either side of its direction.
      const cosine = Math.max(-1, Math.min(1, reach));
      const along = (radius * cosine) / distance;
      const across = (radius * Math.sqrt(1 - cosine * cosine)) / distance;
      const x1 = along * du - across * dv;
      const y1 = along * dv + across * du;
      const x2 = along * du + across * dv;
      const y2 = along * dv - across * du;
      const startsAt1 = x1 > 0 && Math.abs(y1) < radius * START_ANGLE;
      const startsAt2 = x2 > 0 && Math.abs(y2) < radius * START_ANGLE;
      const startsTouching = startsAt1 || startsAt2;
      // If the ball moves toward a point that it touches, it is blocked before it can turn.
      const isBlocked = startsTouching && dv > 0;
      // If it moves away, only a contact later in the turn counts.
      if (startsAt1 && startsAt2 && !isBlocked) continue;
      const isSecond = startsTouching ? startsAt1 : isBefore(x2, y2, x1, y1);
      const contactX = isSecond ? x2 : x1;
      const contactY = isSecond ? y2 : y1;
      touched[found] = k;
      contacts[2 * found] = isBlocked ? radius : contactX;
      contacts[2 * found + 1] = isBlocked ? 0 : contactY;
      found++;
    }
    return found;
  }

  /**
   * Convert a position on the circle to 3D.
   *
   * @param {number} x
   * @param {number} y
   * @param {Float64Array} out
   */
  write(x, y, out) {
    out[0] = this.mx + x * this.#ux + y * this.#vx;
    out[1] = this.my + x * this.#uy + y * this.#vy;
    out[2] = this.mz + x * this.#uz + y * this.#vz;
  }

  /** @param {number} count */
  #reserve(count) {
    if (count <= this.touched.length) return;
    this.touched = new Uint32Array(2 * count);
    this.contacts = new Float64Array(4 * count);
  }
}

/**
 * Whether the ball reaches the first position before the second.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 */
export function isBefore(x1, y1, x2, y2) {
  const isSecondHalf = isInSecondHalf(x2, y2);
  return isInSecondHalf(x1, y1) === isSecondHalf ? x1 * y2 - y1 * x2 > 0 : isSecondHalf;
}

/**
 * Whether the ball reaches two positions at the same time, up to rounding. Positions just
 * after the start and just before the end of the turn are close together, but not
 * simultaneous.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {number} radius - Radius of the circle.
 */
export function isSimultaneous(x1, y1, x2, y2, radius) {
  return (
    x1 * x2 + y1 * y2 > 0 &&
    Math.abs(x1 * y2 - y1 * x2) <= radius * radius * TIE_ANGLE &&
    (isInSecondHalf(x1, y1) === isInSecondHalf(x2, y2) || x1 < 0)
  );
}

/**
 * Whether an angle is at least half a turn.
 *
 * @param {number} x
 * @param {number} y
 */
function isInSecondHalf(x, y) {
  return y < 0 || (y === 0 && x < 0);
}
