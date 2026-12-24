import { existsSync, readFileSync } from 'node:fs'
import { bunny } from './clouds.js'

const directory = new URL('../../BPA.jl/data/bunny/data/', import.meta.url)

// A Stanford .xf contains a row-major rigid transform. Only positions translate.
export function align(points, normals, matrix) {
  if (matrix.length !== 16 || !matrix.every(Number.isFinite)) throw Error('Invalid scan transform')
  for (const array of [points, normals]) {
    for (let i = 0; i < array.length; i += 3) {
      const x = array[i],
        y = array[i + 1],
        z = array[i + 2]
      for (let j = 0; j < 3; j++) {
        const row = j * 4
        array[i + j] =
          matrix[row] * x +
          matrix[row + 1] * y +
          matrix[row + 2] * z +
          (array === points ? matrix[row + 3] : 0)
      }
    }
  }
}

export function rawBunny() {
  const list = new URL('bunny_scans.txt', directory)
  if (!existsSync(list)) return null
  const names = readFileSync(list, 'utf8').replace(/#.*/g, '').trim().split(/\s+/)
  const read = (file) => readFileSync(new URL(file, directory), 'utf8')
  const scans = names.map((name) => {
    const [p, n] = bunny(read(name + '.off'))
    align(
      p,
      n,
      read(name + '.xf')
        .trim()
        .split(/\s+/)
        .map(Number),
    )
    return [p, n]
  })
  const points = new Float64Array(scans.reduce((sum, [p]) => sum + p.length, 0))
  const normals = new Float64Array(points.length)
  let offset = 0
  for (const [p, n] of scans) {
    points.set(p, offset)
    normals.set(n, offset)
    offset += p.length
  }
  return { points, normals, radius: 0.00125, scans: names.length }
}
