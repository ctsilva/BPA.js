// Stable bucket sort by voxel, with x varying fastest. Point IDs stay in input order.
export class Grid {
  constructor(p, side) {
    const n = p.length / 3
    this.inv = 1 / side
    let x0 = Infinity,
      y0 = Infinity,
      z0 = Infinity
    for (let i = 0; i < p.length; i += 3) {
      x0 = Math.min(x0, p[i])
      y0 = Math.min(y0, p[i + 1])
      z0 = Math.min(z0, p[i + 2])
    }
    this.x0 = x0
    this.y0 = y0
    this.z0 = z0
    const coords = new Float64Array(p.length)
    let nx = 0,
      ny = 0,
      nz = 0
    for (let i = 0; i < p.length; i += 3) {
      nx = Math.max(nx, 1 + (coords[i] = Math.floor((p[i] - x0) * this.inv)))
      ny = Math.max(ny, 1 + (coords[i + 1] = Math.floor((p[i + 1] - y0) * this.inv)))
      nz = Math.max(nz, 1 + (coords[i + 2] = Math.floor((p[i + 2] - z0) * this.inv)))
    }
    if (!Number.isSafeInteger(Math.max(nx, ny, nz)))
      throw new RangeError('Coordinate range too large for radius')
    this.nx = nx
    this.ny = ny
    this.nz = nz
    let slots = nx * ny * nz
    this.map = null
    this.wide = !Number.isSafeInteger(slots)
    const ids = (this.ids = new Uint32Array(n))
    const cells = new Uint32Array(n)
    if (slots > Math.max(4096, 8 * n)) {
      this.map = new Map()
      for (let i = 0; i < n; i++) ids[i] = i
      ids.sort(
        (a, b) =>
          coords[3 * a + 2] - coords[3 * b + 2] ||
          coords[3 * a + 1] - coords[3 * b + 1] ||
          coords[3 * a] - coords[3 * b],
      )
      for (const id of ids) {
        const key = this.key(coords[id * 3], coords[id * 3 + 1], coords[id * 3 + 2])
        if (!this.map.has(key)) this.map.set(key, this.map.size)
        cells[id] = this.map.get(key)
      }
      slots = this.map.size
    } else {
      for (let i = 0; i < n; i++)
        cells[i] = this.key(coords[3 * i], coords[3 * i + 1], coords[3 * i + 2])
    }
    const start = (this.start = new Uint32Array(slots + 1))
    for (let i = 0; i < n; i++) start[cells[i]]++
    for (let i = 1; i <= slots; i++) start[i] += start[i - 1]
    this.xyz = coords
    for (let i = n - 1; i >= 0; i--) {
      const t = --start[cells[i]]
      ids[t] = i
      for (let k = 0; k < 3; k++) coords[3 * t + k] = p[3 * i + k]
    }
    this.buf = new Uint32Array(n)
  }
  key(x, y, z) {
    return this.wide ? x + ',' + y + ',' + z : x + this.nx * (y + this.ny * z)
  }
  // For emptiness checks stop at the first point strictly inside, excluding the face.
  query(x, y, z, r, a = -1, b = -1, c = -1) {
    const ix = Math.floor((x - this.x0) * this.inv),
      iy = Math.floor((y - this.y0) * this.inv),
      iz = Math.floor((z - this.z0) * this.inv)
    const { start, ids, xyz, buf, map } = this
    const rr = r * r
    let count = 0
    for (let k = Math.max(0, iz - 1); k <= Math.min(this.nz - 1, iz + 1); k++)
      for (let j = Math.max(0, iy - 1); j <= Math.min(this.ny - 1, iy + 1); j++)
        for (let i = Math.max(0, ix - 1); i <= Math.min(this.nx - 1, ix + 1); i++) {
          const key = this.key(i, j, k)
          const s = map ? map.get(key) : key
          if (s === undefined) continue
          for (let t = start[s]; t < start[s + 1]; t++) {
            const dx = xyz[3 * t] - x,
              dy = xyz[3 * t + 1] - y,
              dz = xyz[3 * t + 2] - z
            const d = dx * dx + dy * dy + dz * dz
            if (a < 0) {
              if (d <= rr) buf[count++] = ids[t]
            } else if (d < rr && ids[t] !== a && ids[t] !== b && ids[t] !== c) return 1
          }
        }
    return count
  }
}
