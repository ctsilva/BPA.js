/**
 * @module Camera
 * An orbit camera that always looks at the middle of the scene, with Z up.
 */

/** Starting angles, in radians. LiDAR scenes are flat, so look at them from higher up. */
const OBJECT_VIEW = { yaw: 0.6, pitch: 0.4 };
const LIDAR_VIEW = { yaw: -0.48, pitch: 0.82 };
/** Just short of straight up or down, in radians. */
const MAX_PITCH = 1.56;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 35;
/** Radians per dragged pixel. */
const ORBIT_SPEED = 0.008;
/** Zoom per scrolled pixel, as an exponent. */
const WHEEL_SPEED = 0.0015;

/** Vertical field of view: 45 degrees. */
const FIELD_OF_VIEW = Math.PI / 4;
/** Distance to the scene at zoom 1, in scene radii. */
const DISTANCE = 3.2;
/** Clipping planes, in scene radii. The far one is measured from the scene's center, and
 * leaves room for the floor. */
const NEAR = 0.001;
const FAR = 10;

export class Camera {
  zoom = 1;
  #yaw = 0;
  #pitch = 0;
  /** Offset of the scene on the screen, in CSS pixels. */
  #x = 0;
  #y = 0;

  /** Show the whole scene from its starting angle. */
  reset(isLidar) {
    const { yaw, pitch } = isLidar ? LIDAR_VIEW : OBJECT_VIEW;
    this.#yaw = yaw;
    this.#pitch = pitch;
    this.zoom = 1;
    this.#x = 0;
    this.#y = 0;
  }

  zoomBy(factor) {
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
  }

  pan(dx, dy) {
    this.#x += dx;
    this.#y += dy;
  }

  orbit(dx, dy) {
    this.#yaw -= dx * ORBIT_SPEED;
    this.#pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, this.#pitch + dy * ORBIT_SPEED));
  }

  /**
   * Compute the view for a canvas.
   *
   * @param {{ center: number[], radius: number }} bounds - Bounding sphere of the scene.
   * @param {number} width - In device pixels.
   * @param {number} height
   * @param {number} pixelRatio - Device pixels per CSS pixel.
   * @returns The axes as rows of a view matrix, the focal length in pixels, and distances
   *   along the view direction.
   */
  view({ center, radius }, width, height, pixelRatio) {
    const cosYaw = Math.cos(this.#yaw);
    const sinYaw = Math.sin(this.#yaw);
    const sinPitch = Math.sin(this.#pitch);
    const cosPitch = Math.cos(this.#pitch);
    const focal = height / (2 * Math.tan(FIELD_OF_VIEW / 2));
    const distance = (DISTANCE * radius * Math.max(1, height / width)) / this.zoom;
    const pixelsPerUnit = focal / distance;
    /** An axis, and the offset that moves the scene's center to `shift` along it. */
    const row = (axis, shift) => [...axis, shift - axis.reduce((sum, value, k) => sum + value * center[k], 0)];
    return {
      right: row([cosYaw, sinYaw, 0], (this.#x * pixelRatio) / pixelsPerUnit),
      up: row([-sinYaw * sinPitch, cosYaw * sinPitch, cosPitch], (-this.#y * pixelRatio) / pixelsPerUnit),
      eye: row([sinYaw * cosPitch, -cosYaw * cosPitch, sinPitch], 0),
      focal,
      distance,
      near: radius * NEAR,
      far: distance + FAR * radius,
    };
  }
}

/** Orbit by dragging, pan with Shift or another button, and zoom by scrolling. */
export function attachPointer(canvas, camera, onChange) {
  let drag = null;
  canvas.onwheel = (event) => {
    event.preventDefault();
    camera.zoomBy(Math.exp(-event.deltaY * WHEEL_SPEED));
    onChange();
  };
  // Panning uses the right button.
  canvas.oncontextmenu = (event) => event.preventDefault();
  canvas.onpointerdown = (event) => {
    canvas.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY, isPan: event.shiftKey || event.button !== 0 };
  };
  canvas.onpointermove = (event) => {
    if (!drag || !canvas.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.isPan) camera.pan(dx, dy);
    else camera.orbit(dx, dy);
    onChange();
  };
  canvas.onlostpointercapture = () => (drag = null);
}
