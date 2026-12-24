/**
 * @module Renderer
 * Draws a point cloud and its growing mesh with WebGPU.
 */
import { VERTEX_LENGTH, boundsOf, cloudVertices, guideLines, toZUp, triangleEdges } from './scene-geometry.js';
import shader from './scene.wgsl';

const BYTES = 4;
const SAMPLE_COUNT = 4;
const DEPTH_FORMAT = 'depth24plus';
/** Bytes in the `Frame` struct of the shader. */
const FRAME_SIZE = 96;
/** The same as `--sky` in the style sheet. */
const SKY = [0.6, 0.8, 1, 1];
/** Limits the canvas to this many device pixels per CSS pixel. */
const MAX_PIXEL_RATIO = 2;
/** Radius of a point at zoom 1, and its limit, in CSS pixels. */
const POINT_SIZE = 2.6;
const LIDAR_POINT_SIZE = 2.2;
const MAX_POINT_SIZE = 6;
/** Indices to reserve per point, slightly more than a closed surface needs. */
const INDICES_PER_POINT = 7;

/**
 * @typedef {object} View
 * @property {'points' | 'surface' | 'wire'} mode
 * @property {number} indexCount - How much of the mesh to draw.
 * @property {boolean} showPoints - Draw the points on top of the mesh.
 * @property {number} palette - Matches the palettes in the shader.
 * @property {boolean} floor
 * @property {boolean} box
 * @property {boolean} smooth - Interpolate the vertex normals.
 */

export class Renderer {
  #canvas;
  #device;
  #context;
  #format;
  #frame;
  #frameGroup;
  #pipelines;
  /** Buffers and textures that depend on the cloud, the mesh or the canvas size. */
  #cloud = null;
  #mesh = null;
  #targets = null;

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {(message: string) => void} onError - Called if the GPU fails later.
   */
  static async create(canvas, onError) {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter)
      throw Error('WebGPU is unavailable. Open this file in a browser with WebGPU and hardware acceleration enabled.');
    const device = await adapter.requestDevice();
    device.lost.then((info) => onError('WebGPU device lost. Reload the demo. ' + info.message));
    device.onuncapturederror = (event) => onError(event.error.message);
    const module = device.createShaderModule({ code: shader });
    const { messages } = await module.getCompilationInfo();
    const error = messages.find((message) => message.type === 'error');
    if (error) throw Error(error.message);
    return new Renderer(canvas, device, module);
  }

  /** Use `create`, which checks the shader first. */
  constructor(canvas, device, module) {
    this.#canvas = canvas;
    this.#device = device;
    this.#context = canvas.getContext('webgpu');
    this.#format = navigator.gpu.getPreferredCanvasFormat();
    this.#context.configure({ device, format: this.#format, alphaMode: 'premultiplied' });
    this.#frame = this.#createBuffer(FRAME_SIZE, GPUBufferUsage.UNIFORM);
    const visibility = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility, buffer: {} }] });
    this.#frameGroup = device.createBindGroup({
      layout,
      entries: [{ binding: 0, resource: { buffer: this.#frame } }],
    });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const createPipeline = (topology, vertex, fragment, stepMode = 'vertex') =>
      this.#createPipeline({ module, layout: pipelineLayout, topology, vertex, fragment, stepMode });
    this.#pipelines = {
      surface: createPipeline('triangle-list', 'surfaceVertex', 'surfaceColor'),
      wire: createPipeline('line-list', 'surfaceVertex', 'edgeColor'),
      points: createPipeline('triangle-strip', 'pointVertex', 'pointColor', 'instance'),
      guides: createPipeline('line-list', 'guideVertex', 'guideColor'),
    };
  }

  /** Replace the point cloud. The mesh stays until new triangles are set. */
  setCloud({ positions, normals, colors, isRangeScan, isLidar }) {
    // Rotate only what is drawn. Reconstruction uses the original coordinates.
    const points = isRangeScan ? toZUp(positions) : positions;
    const directions = isRangeScan ? toZUp(normals) : normals;
    const bounds = boundsOf(points);
    const { vertices, boxCount, floorCount } = guideLines(bounds);
    this.#cloud?.points.destroy();
    this.#cloud?.guides.destroy();
    this.#cloud = {
      points: this.#createVertexBuffer(cloudVertices(points, directions, colors)),
      guides: this.#createVertexBuffer(vertices),
      pointCount: points.length / 3,
      boxCount,
      floorCount,
      bounds,
      isLidar,
    };
  }

  /** Upload the triangles in a range of `indices`, which may continue earlier ones. */
  setTriangles(indices, start, end) {
    if (!this.#mesh || this.#mesh.capacity < end) {
      const capacity = Math.max(this.#cloud.pointCount * INDICES_PER_POINT, 2 * end);
      this.#mesh?.faces.destroy();
      this.#mesh?.edges.destroy();
      this.#mesh = {
        capacity,
        faces: this.#createBuffer(capacity * BYTES, GPUBufferUsage.INDEX),
        edges: this.#createBuffer(2 * capacity * BYTES, GPUBufferUsage.INDEX),
      };
      // The new buffers are empty, so upload the earlier triangles too.
      start = 0;
    }
    const added = indices.subarray(start, end);
    this.#device.queue.writeBuffer(this.#mesh.faces, start * BYTES, added);
    this.#device.queue.writeBuffer(this.#mesh.edges, 2 * start * BYTES, triangleEdges(added));
  }

  /**
   * @param {import('./camera.js').Camera} camera
   * @param {View} view
   */
  draw(camera, view) {
    const pixelRatio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    this.#resize(pixelRatio);
    this.#writeFrame(camera, view, pixelRatio);
    const encoder = this.#device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.#targets.color.createView(),
          resolveTarget: this.#context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'discard',
          clearValue: SKY,
        },
      ],
      depthStencilAttachment: {
        view: this.#targets.depth.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    pass.setBindGroup(0, this.#frameGroup);
    this.#drawGuides(pass, view);
    this.#drawScene(pass, view);
    pass.end();
    this.#device.queue.submit([encoder.finish()]);
  }

  #drawGuides(pass, { floor, box }) {
    const { guides, boxCount, floorCount } = this.#cloud;
    if (!floor && !box) return;
    pass.setPipeline(this.#pipelines.guides);
    pass.setVertexBuffer(0, guides);
    if (box) pass.draw(boxCount);
    if (floor) pass.draw(floorCount, 1, boxCount);
  }

  #drawScene(pass, { mode, showPoints, indexCount }) {
    const { points, pointCount } = this.#cloud;
    pass.setVertexBuffer(0, points);
    if (mode !== 'points' && indexCount) {
      const isWire = mode === 'wire';
      pass.setPipeline(this.#pipelines[mode]);
      pass.setIndexBuffer(isWire ? this.#mesh.edges : this.#mesh.faces, 'uint32');
      // Each triangle has three indices, but its edges have six.
      pass.drawIndexed(isWire ? 2 * indexCount : indexCount);
    }
    if (mode === 'points' || showPoints || !indexCount) {
      pass.setPipeline(this.#pipelines.points);
      pass.draw(4, pointCount);
    }
  }

  /** Match the canvas and the textures behind it to the size on the page. */
  #resize(pixelRatio) {
    const canvas = this.#canvas;
    const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
    const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
    if (this.#targets && canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    this.#targets?.color.destroy();
    this.#targets?.depth.destroy();
    const createTarget = (format) =>
      this.#device.createTexture({
        size: [width, height],
        format,
        sampleCount: SAMPLE_COUNT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    this.#targets = { color: createTarget(this.#format), depth: createTarget(DEPTH_FORMAT) };
  }

  /** Must match the `Frame` struct in the shader. */
  #writeFrame(camera, { mode, indexCount, palette, floor, smooth }, pixelRatio) {
    const { width, height } = this.#canvas;
    const { bounds, isLidar } = this.#cloud;
    const { right, up, eye, focal, distance, near, far } = camera.view(bounds, width, height, pixelRatio);
    const baseSize = isLidar ? LIDAR_POINT_SIZE : POINT_SIZE;
    const pointSize = pixelRatio * Math.min(MAX_POINT_SIZE, baseSize * Math.sqrt(camera.zoom));
    const isOnMesh = mode !== 'points' && indexCount > 0;
    const elevationScale = 1 / (bounds.high[2] - bounds.low[2] || 1);
    const frame = new Float32Array([
      ...right,
      ...up,
      ...eye,
      (2 * focal) / width,
      (2 * focal) / height,
      Number(floor),
      (isOnMesh ? -pointSize : pointSize) / width,
      palette,
      elevationScale,
      -bounds.low[2] * elevationScale,
      pointSize / height,
      distance,
      near,
      far / (far - near),
      Number(smooth),
    ]);
    this.#device.queue.writeBuffer(this.#frame, 0, frame);
  }

  #createBuffer(size, usage) {
    return this.#device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
  }

  #createVertexBuffer(data) {
    const buffer = this.#createBuffer(data.byteLength, GPUBufferUsage.VERTEX);
    this.#device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  }

  #createPipeline({ module, layout, topology, vertex, fragment, stepMode }) {
    const attributes = [0, 1, 2].map((location) => ({
      format: 'float32x3',
      offset: 3 * location * BYTES,
      shaderLocation: location,
    }));
    return this.#device.createRenderPipeline({
      layout,
      vertex: {
        module,
        entryPoint: vertex,
        buffers: [{ arrayStride: VERTEX_LENGTH * BYTES, stepMode, attributes }],
      },
      fragment: { module, entryPoint: fragment, targets: [{ format: this.#format }] },
      primitive: { topology },
      multisample: { count: SAMPLE_COUNT },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'less-equal' },
    });
  }
}
