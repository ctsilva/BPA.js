import { normal } from '../src/geometry.js'

export function sphere(n) {
  const p = new Float64Array(3 * n)
  const angle = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n,
      s = Math.sqrt(1 - y * y)
    p[3 * i] = s * Math.cos(i * angle)
    p[3 * i + 1] = y
    p[3 * i + 2] = s * Math.sin(i * angle)
  }
  return [p, p, 1.5 * Math.sqrt((4 * Math.PI) / n)]
}

// The reference bunny is a plain triangular OFF file. Use its faces only
// to obtain area-weighted vertex normals.
export function bunny(text) {
  const tokens = text.trim().split(/\s+/)
  const nv = Number(tokens[1]),
    nf = Number(tokens[2])
  if (tokens[0] !== 'OFF' || tokens.length !== 4 + 3 * nv + 4 * nf)
    throw Error('Unexpected bunny OFF format')
  const p = Float64Array.from(tokens.slice(4, 4 + 3 * nv), Number)
  const n = new Float64Array(p.length),
    d = new Float64Array(3)
  for (let t = 4 + 3 * nv; t < tokens.length; t += 4) {
    const i = +tokens[t + 1],
      j = +tokens[t + 2],
      k = +tokens[t + 3]
    normal(p, i, j, k, d)
    for (const a of [i, j, k]) for (let q = 0; q < 3; q++) n[3 * a + q] += d[q]
  }
  return [p, n, [0.002, 0.004]]
}
