export function normal(p, i, j, k, out) {
  i *= 3
  j *= 3
  k *= 3
  const x = p[j] - p[i],
    y = p[j + 1] - p[i + 1],
    z = p[j + 2] - p[i + 2]
  const u = p[k] - p[i],
    v = p[k + 1] - p[i + 1],
    w = p[k + 2] - p[i + 2]
  out[0] = y * w - z * v
  out[1] = z * u - x * w
  out[2] = x * v - y * u
}

export function dot(n, i, d) {
  return n[3 * i] * d[0] + n[3 * i + 1] * d[1] + n[3 * i + 2] * d[2]
}

// Lift the circumcenter along the outward normal, then check the open ball.
export function emptyCenter(st, i, j, k) {
  const { p, r, grid, center } = st
  const a = 3 * i,
    b = 3 * j,
    c = 3 * k
  const x = p[b] - p[a],
    y = p[b + 1] - p[a + 1],
    z = p[b + 2] - p[a + 2]
  const u = p[c] - p[a],
    v = p[c + 1] - p[a + 1],
    w = p[c + 2] - p[a + 2]
  const nx = y * w - z * v,
    ny = z * u - x * w,
    nz = x * v - y * u
  const nn = nx * nx + ny * ny + nz * nz,
    ab = x * x + y * y + z * z,
    ac = u * u + v * v + w * w
  if (!(nn > 1e-20 * ab * ac)) return false
  const dx = ((ny * z - nz * y) * ac + (v * nz - w * ny) * ab) / (2 * nn)
  const dy = ((nz * x - nx * z) * ac + (w * nx - u * nz) * ab) / (2 * nn)
  const dz = ((nx * y - ny * x) * ac + (u * ny - v * nx) * ab) / (2 * nn)
  const h2 = r * r - (dx * dx + dy * dy + dz * dz)
  if (h2 < 0) return false
  const h = Math.sqrt(h2 / nn)
  center[0] = p[a] + dx + h * nx
  center[1] = p[a + 1] + dy + h * ny
  center[2] = p[a + 2] + dz + h * nz
  return grid.query(center[0], center[1], center[2], r * (1 - 1e-9), i, j, k) === 0
}

function lower(x, y) {
  return y < 0 || (y === 0 && x < 0)
}
function before(x, y, u, v) {
  return lower(x, y) === lower(u, v) ? x * v - y * u > 0 : lower(u, v)
}
function tie(x, y, u, v, rr) {
  return (
    x * u + y * v > 0 &&
    Math.abs(x * v - y * u) <= rr * 1e-7 &&
    (lower(x, y) === lower(u, v) || x < 0)
  )
}

// Project onto the plane normal to i->j. The starting center defines angle zero.
export function pivot(st, i, j, o, offset) {
  const { p, r, grid, center, centers } = st
  const a = 3 * i,
    b = 3 * j
  const mx = (p[a] + p[b]) / 2,
    my = (p[a + 1] + p[b + 1]) / 2,
    mz = (p[a + 2] + p[b + 2]) / 2
  let ax = p[b] - p[a],
    ay = p[b + 1] - p[a + 1],
    az = p[b + 2] - p[a + 2]
  const len = Math.sqrt(ax * ax + ay * ay + az * az)
  if (!len) return -1
  ax /= len
  ay /= len
  az /= len
  let ux = centers[offset] - mx,
    uy = centers[offset + 1] - my,
    uz = centers[offset + 2] - mz
  const drift = ax * ux + ay * uy + az * uz
  ux -= ax * drift
  uy -= ay * drift
  uz -= az * drift
  const rad = Math.sqrt(ux * ux + uy * uy + uz * uz)
  if (!(rad > 1e-12 * len)) return -1
  ux /= rad
  uy /= rad
  uz /= rad
  const vx = ay * uz - az * uy,
    vy = az * ux - ax * uz,
    vz = ax * uy - ay * ux
  const count = grid.query(mx, my, mz, Math.min(2 * r, (rad + r) * (1 + 1e-8)))
  const rr = rad * rad
  let best = -1,
    bx = 0,
    by = 0,
    tied = false,
    score = -1
  // Only simultaneous contacts need a second scan for topology and normal tests.
  for (let pass = 0; pass < 2; pass++) {
    for (let t = 0; t < count; t++) {
      const k = grid.buf[t]
      // The opposite vertex can block a pivot when the ball rolls back into it.
      if (k === i || k === j || (pass && k === o)) continue
      const x = p[k * 3] - mx,
        y = p[k * 3 + 1] - my,
        z = p[k * 3 + 2] - mz
      const du = x * ux + y * uy + z * uz,
        dv = x * vx + y * vy + z * vz
      const d = Math.sqrt(du * du + dv * dv)
      if (d <= 1e-12 * r) continue
      let ratio = (rr + (x * x + y * y + z * z) - r * r) / (2 * rad) / d
      if (Math.abs(ratio) > 1 + 1e-9) continue
      ratio = Math.max(-1, Math.min(1, ratio))
      const s = (rad * ratio) / d,
        h = (rad * Math.sqrt(1 - ratio * ratio)) / d
      // Both roots lie on the trajectory. Ignore departing contact at angle zero.
      let cx = s * du - h * dv,
        cy = s * dv + h * du
      const ex = s * du + h * dv,
        ey = s * dv - h * du
      const ta = cx > 0 && Math.abs(cy) < rad * 1e-6,
        tb = ex > 0 && Math.abs(ey) < rad * 1e-6
      if (ta || tb) {
        if (dv > 0) {
          cx = rad
          cy = 0
        } else if (ta && tb) continue
        else if (ta) {
          cx = ex
          cy = ey
        }
      } else if (before(ex, ey, cx, cy)) {
        cx = ex
        cy = ey
      }
      const same = tie(cx, cy, bx, by, rr),
        earlier = before(cx, cy, bx, by)
      if (pass) {
        if (!same && !earlier) continue
        const value = st.score(i, k, j)
        if (value < score || (value === score && k >= best)) continue
        score = value
      } else if (same) {
        tied = true
        if (!earlier) continue
      } else {
        if (best !== -1 && !earlier) continue
        tied = false
      }
      best = k
      bx = cx
      by = cy
    }
    if (!tied) break
  }
  if (best === o || best < 0) return -1
  center[0] = mx + bx * ux + by * vx
  center[1] = my + bx * uy + by * vy
  center[2] = mz + bx * uz + by * vz
  return best
}
