import { createRequire } from 'node:module'
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { crop } from './survey.mjs'
import { bunny, sphere } from '../fixtures/clouds.js'

import { rawBunny } from '../fixtures/scans.js'

const require = createRequire(import.meta.url)
function dependency(name) {
  return require(require.resolve(name, { paths: [process.cwd(), '../autark-pointcloud'] }))
}
const { rolldown } = dependency('rolldown')
const root = process.env.POINT_CLOUDS || join(homedir(), 'data/pointclouds')
const data = []
const encode = (a) => a && Buffer.from(a.buffer).toString('base64')
function add(label, unit, radius, p, n, rgb, options = {}) {
  console.log(label, p.length / 3, 'points')
  data.push({
    label,
    unit,
    radius,
    ...options,
    double: p instanceof Float64Array,
    p: encode(p),
    n: encode(n),
    rgb: encode(rgb),
  })
}
const off = '../BPA.jl/data/bunny/reconstruction/bun_zipper.off'
if (existsSync(off)) {
  const [p, n] = bunny(readFileSync(off, 'utf8'))
  // Keep the exact reference coordinates for BPA. Rotate only for display.
  add('Stanford bunny', 'mm', 2, p, n, null, { secondPass: true })
}
const raw = rawBunny()
if (raw) {
  add('Stanford bunny · raw scans', 'mm', raw.radius * 1000, raw.points, raw.normals, null, {
    scans: raw.scans,
  })
}
const surveys = [
  ['VLX-001', [642813.3542, 1446138.347, 340.2], 11, 0.085],
  ['MX50-002', [641943.7981, 1445371.128, 356.4789], 14, 0.11],
]
for (const [name, origin, width, cell] of surveys) {
  const file = join(root, name + '.copc.laz')
  if (!existsSync(file)) continue
  const { p, rgb } = crop(file, await dependency('laz-perf').create(), origin, width, cell)
  add('FIELDViewR · ' + name, 'm', cell * 1.6, p, null, rgb)
}
const [p, n, r] = sphere(12000)
add('Fibonacci sphere', 'units', r, p, n)

async function bundle(input) {
  const build = await rolldown({ input })
  try {
    return (await build.generate({ format: 'iife' })).output[0].code
  } finally {
    await build.close()
  }
}
const script = inline(
  'const samples=' +
    JSON.stringify(data) +
    ',workerSource=' +
    JSON.stringify(await bundle('demo/worker.js')) +
    ';\n' +
    (await bundle('demo/main.js')),
)
const html = readFileSync('demo/index.html', 'utf8')
  .replace('/*STYLE*/', () => readFileSync('demo/style.css', 'utf8'))
  .replace('/*SCRIPT*/', () => script)
function inline(str) {
  return str.replaceAll('</script', '<\\/script')
}
mkdirSync('dist', { recursive: true })
writeFileSync('dist/bpa.html', html)
