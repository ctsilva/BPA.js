import { renderer } from './render.js'
const $ = (id) => document.getElementById(id)
const view = $('view'),
  source = $('source'),
  radius = $('radius'),
  multi = $('multi'),
  progress = $('progress'),
  color = $('color'),
  overlay = $('overlay'),
  play = $('play')
const number = (n) => n.toLocaleString('en-US')
const decode = (s) => (s ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) : null)
const workerURL = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
let gpu,
  worker,
  sample,
  p,
  n,
  rgb,
  mode = 'surface',
  indices,
  used = 0,
  ready = false,
  timer,
  frame,
  playing = false,
  lastTime
const camera = {}
function fail(message) {
  $('message').hidden = false
  $('message').textContent = message
  status('Error', true)
}
function status(label, busy) {
  $('status').textContent = label
  $('status').classList.toggle('busy', busy)
  ready = !busy
  $('save').disabled = play.disabled = progress.disabled = busy || !used
}
function fit() {
  Object.assign(camera, { yaw: rgb ? -0.48 : -0.05, pitch: rgb ? 0.82 : 0.17, zoom: 1, x: 0, y: 0 })
  draw()
}
function axes({ right, up }) {
  const ctx = $('axes').getContext('2d')
  ctx.clearRect(0, 0, 180, 180)
  ctx.lineWidth = 3
  ctx.font = 'bold 21px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = ctx.fillStyle = ['#ff8d79', '#8bdbac', '#82baff'][i]
    ctx.beginPath()
    ctx.moveTo(90, 90)
    ctx.lineTo(90 + right[i] * 49, 90 - up[i] * 49)
    ctx.stroke()
    ctx.fillText('XYZ'[i], 90 + right[i] * 66, 90 - up[i] * 66)
  }
}
function draw() {
  if (frame || !gpu || !p) return
  frame = requestAnimationFrame((now) => {
    frame = 0
    if (playing) {
      progress.value = +progress.value + Math.max(1, Math.round((now - lastTime) / 6))
      lastTime = now
      if (+progress.value >= 1000) animate(false)
      else draw()
    }
    const part = +progress.value / 1000
    progress.style.setProperty('--fill', part * 100 + '%')
    $('percent').textContent = Math.round(part * 100) + '%'
    const total = Math.round((used / 3) * part) * 3
    axes(gpu.draw(camera, mode, overlay.checked || part < 1 || !ready, +color.value, total, !!rgb))
  })
}
function animate(on) {
  playing = on
  lastTime = performance.now()
  if (on && +progress.value === 1000) progress.value = 0
  if (on && mode === 'points') selectMode('surface')
  play.title = on ? 'Pause' : 'Replay triangle creation'
  play.setAttribute('aria-label', play.title)
  play
    .querySelector('path')
    .setAttribute('d', on ? 'M5 4h4v16H5ZM15 4h4v16h-4Z' : 'M5 4 20 12 5 20Z')
  draw()
}
function selectMode(value) {
  mode = value
  for (const b of document.querySelectorAll('[data-mode]'))
    b.setAttribute('aria-pressed', b.dataset.mode === mode)
  overlay.disabled = mode === 'points'
  draw()
}
function unit(factor) {
  return Number((sample.radius * factor).toPrecision(3)) + ' ' + sample.unit
}
function run() {
  const r = (sample.radius * radius.value) / 100 / (sample.unit === 'mm' ? 1000 : 1)
  const job = (worker = new Worker(workerURL))
  status(n ? 'Pivoting' : 'Estimating', true)
  job.onerror = (e) => fail(e.message)
  job.onmessage = ({ data }) => {
    if (job !== worker) return
    if (data.error) {
      fail(data.error)
      job.terminate()
      return
    }
    if (data.n) {
      n = data.n
      gpu.cloud(p, n, rgb, sample.unit === 'mm')
      $('normalMs').textContent = Math.round(data.normalTime) + ' ms'
      status('Pivoting', true)
    }
    if (data.batch) {
      const end = used + data.batch.length
      if (end > indices.length) {
        const next = new Uint32Array(end * 2)
        next.set(indices)
        indices = next
      }
      indices.set(data.batch, used)
      gpu.upload(indices, used, end)
      used = end
      $('faces').textContent = number(used / 3)
    }
    if (data.stats) {
      $('edges').textContent = number(data.stats.boundaryEdges)
      $('elapsed').textContent = Math.round(data.time) + ' ms'
      status(used ? 'Complete' : 'No faces', false)
      job.terminate()
    }
    draw()
  }
  job.postMessage({ p, n, radii: multi.checked ? [r, 2 * r] : [r], search: sample.radius * 2.1 })
}
function queue(delay = 0) {
  clearTimeout(timer)
  worker?.terminate()
  worker = null
  animate(false)
  progress.value = 1000
  used = 0
  $('message').hidden = true
  $('faces').textContent = '0'
  $('elapsed').textContent = $('edges').textContent = '—'
  $('radiusText').textContent = unit(radius.value / 100)
  radius.style.setProperty(
    '--fill',
    ((radius.value - radius.min) / (radius.max - radius.min)) * 100 + '%',
  )
  status('Waiting', true)
  timer = setTimeout(run, delay)
}
function reset() {
  radius.value = 100
  multi.checked = sample.unit === 'mm'
  queue()
}
function load() {
  sample = samples[source.selectedIndex]
  const ArrayType = sample.double ? Float64Array : Float32Array
  p = new ArrayType(decode(sample.p).buffer)
  n = sample.n ? new ArrayType(decode(sample.n).buffer) : null
  rgb = decode(sample.rgb)
  indices = new Uint32Array(p.length * 2)
  $('title').textContent = sample.label
  $('caption').textContent =
    number(p.length / 3) +
    ' points · ' +
    (rgb ? 'Mobile LiDAR' : sample.unit === 'mm' ? 'Range scan' : 'Synthetic')
  $('count').textContent = number(p.length / 3)
  $('normals').textContent = rgb ? 'Local PCA' : sample.unit === 'mm' ? 'From faces' : 'Analytic'
  $('normalMs').textContent = rgb ? '—' : 'Provided'
  $('low').textContent = unit(0.3)
  $('high').textContent = unit(2.2)
  color.options[2].disabled = !rgb
  color.value = rgb ? '2' : '0'
  gpu.cloud(p, n, rgb, sample.unit === 'mm')
  fit()
  reset()
}
function zoom(factor) {
  camera.zoom = Math.max(0.25, Math.min(35, camera.zoom * factor))
  draw()
}
function exportMesh() {
  if (!ready || !used) return
  const rows = ['# ' + sample.label + ' (' + (sample.unit === 'mm' ? 'm' : sample.unit) + ')']
  for (let i = 0; i < p.length; i += 3) rows.push('v ' + p[i] + ' ' + p[i + 1] + ' ' + p[i + 2])
  for (let i = 0; i < used; i += 3)
    rows.push('f ' + (1 + indices[i]) + ' ' + (1 + indices[i + 1]) + ' ' + (1 + indices[i + 2]))
  const a = document.createElement('a')
  a.download = sample.label.replace(/[^a-z0-9]+/gi, '-') + '.obj'
  a.href = URL.createObjectURL(new Blob([rows.join('\n') + '\n'], { type: 'text/plain' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
async function start() {
  gpu = await renderer(view, fail)
  $('gpu').className = 'gpu ready'
  for (const item of samples) source.add(new Option(item.label))
  source.onchange = load
  $('save').onclick = exportMesh
  $('reset').onclick = reset
  radius.oninput = () => queue(140)
  multi.onchange = () => queue()
  for (const b of document.querySelectorAll('[data-mode]'))
    b.onclick = () => selectMode(b.dataset.mode)
  overlay.onchange = color.onchange = draw
  play.onclick = () => animate(!playing)
  progress.oninput = () => {
    animate(false)
    if (mode === 'points') selectMode('surface')
  }
  $('fit').onclick = fit
  $('plus').onclick = () => zoom(1.25)
  $('minus').onclick = () => zoom(0.8)
  view.onwheel = (e) => {
    e.preventDefault()
    zoom(Math.exp(-e.deltaY * 0.0015))
  }
  view.oncontextmenu = (e) => e.preventDefault()
  let drag
  view.onpointerdown = (e) => {
    view.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button !== 0 }
  }
  view.onpointermove = (e) => {
    if (!drag || !view.hasPointerCapture(e.pointerId)) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    drag.x = e.clientX
    drag.y = e.clientY
    if (drag.pan) {
      camera.x += dx
      camera.y += dy
    } else {
      camera.yaw -= dx * 0.008
      camera.pitch = Math.min(1.56, Math.max(-1.56, camera.pitch + dy * 0.008))
    }
    draw()
  }
  view.onlostpointercapture = () => (drag = null)
  window.onkeydown = (e) => {
    if (e.key === 'f' && !e.metaKey && !e.ctrlKey && e.target.tagName !== 'SELECT') fit()
  }
  new ResizeObserver(draw).observe(view)
  load()
}
start().catch((e) => fail(e.message))
