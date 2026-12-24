import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { reconstruct } from '../index.js'
import { sphere, bunny } from '../fixtures/clouds.js'

import { rawBunny } from '../fixtures/scans.js'

function measure(label, args) {
  let mesh = reconstruct(...args)
  const times = []
  for (let trial = 0; trial < 7; trial++) {
    const start = performance.now()
    mesh = reconstruct(...args)
    times.push(performance.now() - start)
  }
  console.log(
    label,
    times.sort((a, b) => a - b)[3].toFixed(2),
    'ms',
    mesh.triangles.length / 3,
    'faces',
    mesh.stats,
  )
  if (process.argv[2]) {
    const expected = readFileSync(join(process.argv[2], label + '.bin'))
    const actual = Buffer.from(mesh.triangles.buffer)
    if (!actual.equals(expected)) {
      const t = mesh.triangles.findIndex(
        (x, i) => 4 * i >= expected.length || x !== expected.readUInt32LE(4 * i),
      )
      console.error(label, 'triangle mismatch at index offset', t)
      process.exitCode = 1
    } else console.log('Exact Julia match')
  }
}
for (const n of [5000, 100000]) measure('sphere' + n, sphere(n))
const path = new URL('../../BPA.jl/data/bunny/reconstruction/bun_zipper.off', import.meta.url)
if (existsSync(path)) measure('bunny', bunny(readFileSync(path, 'utf8')))
else console.warn('Skipping bunny (missing ' + path + ')')

const raw = rawBunny()
if (raw) measure('bunny-raw', [raw.points, raw.normals, raw.radius])
