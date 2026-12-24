/**
 * @module Demo
 * Connects the page to the reconstruction worker and the renderer.
 *
 * The build defines two globals before this script: `samples`, the embedded point clouds,
 * and `workerSource`, the code of the worker. See `scripts/build.mjs`.
 */
import { Camera, attachPointer } from './camera.js';
import { exportObj } from './export-obj.js';
import { GrowingMesh } from './growing-mesh.js';
import { Renderer } from './renderer.js';
import { Sample, formatCount } from './sample.js';

/** Positions of the mesh growth slider. */
const PROGRESS_STEPS = 1000;
/** Playback time per slider step, in ms. A full replay takes six seconds. */
const STEP_DURATION = 6;
/** Wait for the radius slider to rest before starting a reconstruction, in ms. */
const RADIUS_DELAY = 140;
const ZOOM_STEP = 1.25;
/** The second pass uses a ball this many times larger. */
const SECOND_PASS_SCALE = 2;
/** Radius for normal estimation, relative to the suggested ball radius. */
const NORMAL_RADIUS_SCALE = 2.1;
/** Values of the color menu. */
const NEUTRAL_COLOR = 0;
const SCAN_COLOR = 2;

const PLAY_ICON = 'M5 4 20 12 5 20Z';
const PAUSE_ICON = 'M5 4h4v16H5ZM15 4h4v16h-4Z';
const NO_VALUE = '—';

const byId = (id) => document.getElementById(id);
const formatTime = (ms) => Math.round(ms) + ' ms';
const modeButtons = document.querySelectorAll('[data-mode]');

class Demo {
  #camera = new Camera();
  #mesh = new GrowingMesh(workerSource);
  /** @type {Renderer | null} */
  #renderer = null;
  /** @type {Sample | null} */
  #sample = null;
  #mode = 'surface';
  /** The mesh is complete, or there is none to wait for. */
  #isReady = false;
  #isPlaying = false;
  #lastFrameTime = 0;
  /** Pending timer and animation frame, or 0. */
  #timer = 0;
  #frame = 0;

  async start() {
    this.#renderer = await Renderer.create(byId('view'), (message) => this.fail(message));
    byId('gpu').className = 'gpu ready';
    for (const { label } of samples) byId('source').add(new Option(label));
    this.#attachControls();
    this.#loadSample();
  }

  fail(message) {
    byId('message').hidden = false;
    byId('message').textContent = message;
    this.#setStatus('Error', true);
  }

  #attachControls() {
    const canvas = byId('view');
    byId('source').onchange = () => this.#loadSample();
    byId('save').onclick = () => this.#export();
    byId('reset').onclick = () => this.#resetSettings();
    byId('radius').oninput = () => this.#restart(RADIUS_DELAY);
    byId('multi').onchange = () => this.#restart();
    for (const button of modeButtons) button.onclick = () => this.#setMode(button.dataset.mode);
    for (const id of ['overlay', 'color', 'floor', 'box', 'smooth']) byId(id).onchange = () => this.#draw();
    byId('play').onclick = () => this.#setPlaying(!this.#isPlaying);
    byId('progress').oninput = () => {
      this.#setPlaying(false);
      if (this.#mode === 'points') this.#setMode('surface');
    };
    byId('fit').onclick = () => this.#fitView();
    byId('plus').onclick = () => this.#zoomBy(ZOOM_STEP);
    byId('minus').onclick = () => this.#zoomBy(1 / ZOOM_STEP);
    attachPointer(canvas, this.#camera, () => this.#draw());
    window.onkeydown = (event) => {
      const isShortcut = event.key === 'f' && !event.metaKey && !event.ctrlKey;
      // Typing in a menu selects its options.
      if (isShortcut && event.target.tagName !== 'SELECT') this.#fitView();
    };
    new ResizeObserver(() => this.#draw()).observe(canvas);
  }

  // Samples and reconstruction

  #loadSample() {
    const sample = new Sample(samples[byId('source').selectedIndex]);
    this.#sample = sample;
    this.#mesh.reserve(sample.pointCount);
    byId('title').textContent = sample.label;
    byId('caption').textContent = sample.caption;
    byId('count').textContent = formatCount(sample.pointCount);
    byId('normals').textContent = sample.normalSource;
    byId('normalMs').textContent = sample.normals ? 'Provided' : NO_VALUE;
    byId('low').textContent = sample.formatRadius(byId('radius').min / 100);
    byId('high').textContent = sample.formatRadius(byId('radius').max / 100);
    byId('color').options[SCAN_COLOR].disabled = !sample.isLidar;
    byId('color').value = sample.isLidar ? SCAN_COLOR : NEUTRAL_COLOR;
    this.#renderer.setCloud(sample);
    this.#fitView();
    this.#resetSettings();
  }

  #resetSettings() {
    byId('radius').value = 100;
    byId('multi').checked = this.#sample.hasSecondPass;
    this.#restart();
  }

  /** Discard the mesh, and reconstruct it with the current settings after a delay. */
  #restart(delay = 0) {
    clearTimeout(this.#timer);
    this.#mesh.clear();
    this.#setPlaying(false);
    byId('progress').value = PROGRESS_STEPS;
    byId('message').hidden = true;
    byId('faces').textContent = '0';
    byId('elapsed').textContent = byId('edges').textContent = NO_VALUE;
    byId('radiusText').textContent = this.#sample.formatRadius(byId('radius').value / 100);
    this.#setStatus('Waiting', true);
    this.#timer = setTimeout(() => this.#reconstruct(), delay);
  }

  #reconstruct() {
    const sample = this.#sample;
    const radius = sample.ballRadius(byId('radius').value / 100);
    const request = {
      positions: sample.positions,
      normals: sample.normals,
      radii: byId('multi').checked ? [radius, SECOND_PASS_SCALE * radius] : [radius],
      // Only LiDAR samples need this, and their unit is that of the positions.
      normalRadius: sample.radius * NORMAL_RADIUS_SCALE,
    };
    this.#setStatus(sample.normals ? 'Pivoting' : 'Estimating', true);
    this.#mesh.start(request, {
      onNormals: (normals, time) => {
        // Keep them, so that a new radius does not estimate them again.
        sample.normals = normals;
        this.#renderer.setCloud(sample);
        byId('normalMs').textContent = formatTime(time);
        this.#setStatus('Pivoting', true);
        this.#draw();
      },
      onTriangles: (start, end) => {
        this.#renderer.setTriangles(this.#mesh.indices, start, end);
        byId('faces').textContent = formatCount(end / 3);
        this.#draw();
      },
      onDone: (stats, time) => {
        byId('edges').textContent = formatCount(stats.boundaryEdges);
        byId('elapsed').textContent = formatTime(time);
        this.#setStatus(this.#mesh.length ? 'Complete' : 'No faces', false);
        this.#draw();
      },
      onError: (message) => this.fail(message),
    });
  }

  #setStatus(label, isBusy) {
    byId('status').textContent = label;
    byId('status').classList.toggle('busy', isBusy);
    this.#isReady = !isBusy;
    for (const id of ['save', 'play', 'progress']) byId(id).disabled = isBusy || !this.#mesh.length;
  }

  #export() {
    if (!this.#isReady || !this.#mesh.length) return;
    const { label, positionUnit, positions } = this.#sample;
    exportObj(label, positionUnit, positions, this.#mesh.indices.subarray(0, this.#mesh.length));
  }

  // View

  #fitView() {
    this.#camera.reset(this.#sample.isLidar);
    this.#draw();
  }

  #zoomBy(factor) {
    this.#camera.zoomBy(factor);
    this.#draw();
  }

  #setMode(mode) {
    this.#mode = mode;
    for (const button of modeButtons) button.setAttribute('aria-pressed', button.dataset.mode === mode);
    byId('overlay').disabled = mode === 'points';
    this.#draw();
  }

  /** Start or stop the replay of the mesh growth. */
  #setPlaying(isPlaying) {
    const play = byId('play');
    const progress = byId('progress');
    this.#isPlaying = isPlaying;
    this.#lastFrameTime = performance.now();
    if (isPlaying && Number(progress.value) === PROGRESS_STEPS) progress.value = 0;
    if (isPlaying && this.#mode === 'points') this.#setMode('surface');
    play.title = isPlaying ? 'Pause' : 'Replay triangle creation';
    play.setAttribute('aria-label', play.title);
    play.querySelector('path').setAttribute('d', isPlaying ? PAUSE_ICON : PLAY_ICON);
    this.#draw();
  }

  #advancePlayback(now) {
    const progress = byId('progress');
    const steps = Math.max(1, Math.round((now - this.#lastFrameTime) / STEP_DURATION));
    progress.value = Number(progress.value) + steps;
    this.#lastFrameTime = now;
    if (Number(progress.value) >= PROGRESS_STEPS) this.#setPlaying(false);
    else this.#draw();
  }

  /** Draw in the next frame, once however often this is called. */
  #draw() {
    if (this.#frame || !this.#renderer || !this.#sample) return;
    this.#frame = requestAnimationFrame((now) => {
      this.#frame = 0;
      if (this.#isPlaying) this.#advancePlayback(now);
      const progress = byId('progress').value / PROGRESS_STEPS;
      byId('percent').textContent = Math.round(progress * 100) + '%';
      this.#renderer.draw(this.#camera, {
        mode: this.#mode,
        indexCount: 3 * Math.round((this.#mesh.length / 3) * progress),
        // Show the points that the growing mesh has not reached yet.
        showPoints: byId('overlay').checked || progress < 1 || !this.#isReady,
        palette: Number(byId('color').value),
        floor: byId('floor').checked,
        box: byId('box').checked,
        smooth: byId('smooth').checked,
      });
    });
  }
}

const demo = new Demo();
demo.start().catch((error) => demo.fail(error.message));
