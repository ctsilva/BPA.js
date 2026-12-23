const shader = `
struct Frame {
  right:vec4f, up:vec4f, eye:vec4f, scale:vec4f, settings:vec4f
}
@group(0) @binding(0) var<uniform> frame:Frame;
struct Input { @location(0) pos:vec3f, @location(1) normal:vec3f, @location(2) rgb:vec3f }
struct Out {
  @builtin(position) pos:vec4f, @location(0) @interpolate(perspective, centroid) n:vec3f, @location(1) @interpolate(perspective, centroid) color:vec3f,
  @location(2) uv:vec2f
}
fn project(v:Input)->Out {
  var o:Out;
  let p=vec4f(v.pos,1);
  o.pos=vec4f(dot(frame.right,p)*frame.scale.x,dot(frame.up,p)*frame.scale.y,0.5-dot(frame.eye,p)*frame.scale.z,1);
  o.n=vec3f(dot(frame.right.xyz,v.normal),dot(frame.up.xyz,v.normal),dot(frame.eye.xyz,v.normal));
  o.color=vec3f(.89,.855,.79);
  if(frame.settings.x==1){
    let h=clamp(v.pos.z*frame.settings.y+frame.settings.z,0.,1.);
    o.color=mix(mix(vec3f(.19,.36,.78),vec3f(.20,.81,.76),smoothstep(0.,.5,h)),vec3f(1.,.63,.22),smoothstep(.5,1.,h));
  }
  if(frame.settings.x==2){o.color=v.rgb;}
  o.uv=vec2f(0);
  return o;
}
@vertex fn surface(v:Input)->Out{return project(v);}
@vertex fn points(v:Input,@builtin(vertex_index) id:u32)->Out{
  var o=project(v);
  o.uv=vec2f(f32(id&1u),f32(id>>1u))*2.-1.;
  o.pos.x+=o.uv.x*abs(frame.scale.w);
  o.pos.y+=o.uv.y*frame.settings.w;
  o.pos.z-=.00015;
  return o;
}
@fragment fn shade(o:Out)->@location(0) vec4f{
  let n=o.n*inverseSqrt(max(1e-26,dot(o.n,o.n)));
  let key=max(0.,dot(n,normalize(vec3f(-.52,.72,.55))));
  let fill=max(0.,dot(n,normalize(vec3f(.86,.35,.1))));
  let rim=pow(1.-clamp(abs(n.z),0.,1.),3.);
  let gloss=pow(max(0.,dot(n,normalize(vec3f(-.3,.45,.85)))),25.);
  let light=vec3f(.29,.31,.36)+vec3f(.65,.64,.61)*key+vec3f(.24,.28,.34)*fill+.07*n.y;
  var rgb=o.color*light+rim*vec3f(.25,.29,.34)+gloss*.055;
  if(frame.settings.x==2){rgb=o.color*(.84+.27*key);}
  return vec4f(rgb,1);
}
@fragment fn dotColor(o:Out)->@location(0) vec4f{
  if(dot(o.uv,o.uv)>1.){discard;}
  return vec4f(select(o.color,vec3f(.46,.71,.83),frame.scale.w<0.),1);
}
@fragment fn stroke(o:Out)->@location(0) vec4f{return vec4f(o.color*.84,1);}
`

export async function renderer(canvas, fail) {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter)
    throw Error(
      'WebGPU is unavailable. Open this file in a browser with WebGPU and hardware acceleration enabled.',
    )
  const device = await adapter.requestDevice()
  device.lost.then((info) => fail('WebGPU device lost. Reload the demo. ' + info.message))
  device.onuncapturederror = (e) => fail(e.error.message)
  const context = canvas.getContext('webgpu'),
    format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: 'premultiplied' })
  const module = device.createShaderModule({ code: shader })
  const compilation = await module.getCompilationInfo()
  for (const m of compilation.messages) if (m.type === 'error') throw Error(m.message)
  const uniform = device.createBuffer({
    size: 80,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
    ],
  })
  const group = device.createBindGroup({
    layout,
    entries: [{ binding: 0, resource: { buffer: uniform } }],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  function pipeline(topology, entryPoint, fragment) {
    return device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: {
        module,
        entryPoint,
        buffers: [
          {
            arrayStride: 36,
            stepMode: entryPoint === 'points' ? 'instance' : 'vertex',
            attributes: [0, 1, 2].map((k) => ({
              format: 'float32x3',
              offset: 12 * k,
              shaderLocation: k,
            })),
          },
        ],
      },
      fragment: { module, entryPoint: fragment, targets: [{ format }] },
      primitive: { topology },
      multisample: { count: 4 },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
    })
  }
  const pipelines = {
    surface: pipeline('triangle-list', 'surface', 'shade'),
    wire: pipeline('line-list', 'surface', 'stroke'),
    points: pipeline('triangle-strip', 'points', 'dotColor'),
  }
  let vertices, faces, lines, depth, color, center, extent, zScale, zOffset, count
  function buffer(size, usage) {
    return device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
  }
  function cloud(p, n, rgb, yUp) {
    if (yUp) {
      const rotate = (a) => {
        const out = a.slice()
        for (let i = 0; i < a.length; i += 3) {
          out[i + 1] = -a[i + 2]
          out[i + 2] = a[i + 1]
        }
        return out
      }
      p = rotate(p)
      n = rotate(n)
    }
    count = p.length / 3
    const data = new Float32Array(count * 9),
      lo = [Infinity, Infinity, Infinity],
      hi = lo.map((x) => -x)
    for (let i = 0; i < p.length; i++) {
      const k = i % 3,
        t = 9 * Math.floor(i / 3) + k
      lo[k] = Math.min(lo[k], p[i])
      hi[k] = Math.max(hi[k], p[i])
      data[t] = p[i]
      data[t + 3] = n?.[i] ?? 0
      data[t + 6] = (rgb?.[i] ?? 255) / 255
    }
    center = lo.map((x, k) => (hi[k] + x) / 2)
    extent = Math.max(...hi.map((x, k) => x - lo[k]))
    zScale = 1 / (hi[2] - lo[2] || 1)
    zOffset = -lo[2] * zScale
    vertices?.destroy()
    vertices = buffer(data.byteLength, GPUBufferUsage.VERTEX)
    device.queue.writeBuffer(vertices, 0, data)
  }
  function upload(indices, start, end) {
    if (!faces || faces.size < end * 4) {
      const capacity = Math.max(count * 7, 2 * end)
      faces?.destroy()
      lines?.destroy()
      faces = buffer(capacity * 4, GPUBufferUsage.INDEX)
      lines = buffer(capacity * 8, GPUBufferUsage.INDEX)
      start = 0
    }
    device.queue.writeBuffer(faces, 4 * start, indices.subarray(start, end))
    const edges = new Uint32Array((end - start) * 2)
    for (let i = start, t = 0; i < end; i += 3) {
      edges[t++] = indices[i]
      edges[t++] = indices[i + 1]
      edges[t++] = indices[i + 1]
      edges[t++] = indices[i + 2]
      edges[t++] = indices[i + 2]
      edges[t++] = indices[i]
    }
    device.queue.writeBuffer(lines, 8 * start, edges)
  }
  function draw(camera, mode, overlay, palette, total, scan) {
    const ratio = Math.min(devicePixelRatio, 2)
    const w = Math.max(1, Math.round(canvas.clientWidth * ratio)),
      h = Math.max(1, Math.round(canvas.clientHeight * ratio))
    if (!depth || canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      depth?.destroy()
      color?.destroy()
      const texture = (format) =>
        device.createTexture({
          size: [w, h],
          format,
          sampleCount: 4,
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        })
      depth = texture('depth24plus')
      color = texture(format)
    }
    const { yaw, pitch, zoom, x, y } = camera,
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      u = Math.sin(pitch),
      v = Math.cos(pitch)
    const right = [c, s, 0],
      up = [-s * u, c * u, v],
      eye = [s * v, -c * v, u]
    const scale = (Math.min(w, h) * (scan ? 0.6 : 0.665) * zoom) / extent
    const row = (a, shift) => [...a, shift - a.reduce((sum, d, k) => sum + d * center[k], 0)]
    const size = ratio * Math.min(6, (scan ? 2.2 : 2.6) * Math.sqrt(zoom))
    const params = new Float32Array([
      ...row(right, (x * ratio) / scale),
      ...row(up, (-y * ratio + h * 0.053) / scale),
      ...row(eye, 0),
      (2 * scale) / w,
      (2 * scale) / h,
      0.46 / extent,
      (total && mode !== 'points' ? -size : size) / w,
      palette,
      zScale,
      zOffset,
      size / h,
    ])
    device.queue.writeBuffer(uniform, 0, params)
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: color.createView(),
          resolveTarget: context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'discard',
          clearValue: [0, 0, 0, 0],
        },
      ],
      depthStencilAttachment: {
        view: depth.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    })
    pass.setBindGroup(0, group)
    pass.setVertexBuffer(0, vertices)
    if (mode !== 'points' && total) {
      pass.setPipeline(pipelines[mode])
      pass.setIndexBuffer(mode === 'wire' ? lines : faces, 'uint32')
      pass.drawIndexed(total * (mode === 'wire' ? 2 : 1))
    }
    if (mode === 'points' || overlay || !total) {
      pass.setPipeline(pipelines.points)
      pass.draw(4, count)
    }
    pass.end()
    device.queue.submit([encoder.finish()])
    return { right, up }
  }
  return { cloud, upload, draw }
}
