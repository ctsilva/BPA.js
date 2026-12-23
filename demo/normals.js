import { Grid } from '../src/grid.js'

// Jacobi rotations diagonalize a symmetric 3x3 covariance. The eigenvector
// with least variance is perpendicular to the local least-squares plane.
function smallest(a, v) {
  v.fill(0)
  v[0] = v[4] = v[8] = 1
  for (let step = 0; step < 12; step++) {
    let i = 0,
      j = 1
    if (Math.abs(a[2]) > Math.abs(a[1])) j = 2
    if (Math.abs(a[5]) > Math.abs(a[j])) {
      i = 1
      j = 2
    }
    const ij = i * 3 + j,
      ii = i * 4,
      jj = j * 4
    if (Math.abs(a[ij]) < 1e-14) break
    const tau = (a[jj] - a[ii]) / (2 * a[ij])
    const t = (tau < 0 ? -1 : 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau))
    const c = 1 / Math.sqrt(1 + t * t),
      s = t * c
    a[ii] -= t * a[ij]
    a[jj] += t * a[ij]
    a[ij] = a[3 * j + i] = 0
    const k = 3 - i - j,
      x = a[3 * k + i],
      y = a[3 * k + j]
    a[3 * k + i] = a[3 * i + k] = c * x - s * y
    a[3 * k + j] = a[3 * j + k] = s * x + c * y
    for (let row = 0; row < 9; row += 3) {
      const u = v[row + i],
        w = v[row + j]
      v[row + i] = c * u - s * w
      v[row + j] = s * u + c * w
    }
  }
  let k = a[0] < a[4] ? 0 : 1
  if (a[8] < a[4 * k]) k = 2
  return k
}

export function estimate(p, r) {
  const grid = new Grid(p, r),
    n = new Float32Array(p.length)
  const a = new Float64Array(9),
    v = new Float64Array(9)
  for (let i = 0; i < p.length; i += 3) {
    const count = grid.query(p[i], p[i + 1], p[i + 2], r)
    if (count < 4) continue
    let x = 0,
      y = 0,
      z = 0
    a.fill(0)
    for (let t = 0; t < count; t++) {
      const j = grid.buf[t] * 3,
        u = p[j],
        w = p[j + 1],
        h = p[j + 2]
      x += u
      y += w
      z += h
      a[0] += u * u
      a[1] += u * w
      a[2] += u * h
      a[4] += w * w
      a[5] += w * h
      a[8] += h * h
    }
    a[0] -= (x * x) / count
    a[4] -= (y * y) / count
    a[8] -= (z * z) / count
    a[3] = a[1] -= (x * y) / count
    a[6] = a[2] -= (x * z) / count
    a[7] = a[5] -= (y * z) / count
    const k = smallest(a, v)
    const sign = v[k] * x + v[k + 3] * y + v[k + 6] * z > 0 ? -1 : 1
    n[i] = sign * v[k]
    n[i + 1] = sign * v[k + 3]
    n[i + 2] = sign * v[k + 6]
  }
  return n
}
