import { Grid } from './grid.js'
import { dot, normal, emptyCenter, pivot } from './geometry.js'

// Each triangle index doubles as a directed edge ID. Appending faces in pivot
// order gives us a FIFO for free. Closed edges stay indexed to prevent reuse.
const BATCH_SIZE = 4096 * 3
function next(e) {
  return e % 3 === 2 ? e - 2 : e + 1
}
function grow(a) {
  const b = new a.constructor(a.length * 2)
  b.set(a)
  return b
}

class State {
  constructor(p, n, options) {
    this.p = p
    this.n = n
    this.options = options
    const count = p.length / 3,
      size = Math.max(12, 6 * count)
    this.head = new Int32Array(count).fill(-1)
    this.degree = new Int32Array(count)
    this.link = new Int32Array(size)
    this.open = new Uint8Array(size)
    this.faces = new Uint32Array(size)
    this.centers = new Float64Array(size)
    this.center = new Float64Array(3)
    this.dir = new Float64Array(3)
    this.length = 0
    this.stats = {
      seeds: 0,
      pivots: 0,
      joins: 0,
      glues: 0,
      boundaryEdges: 0,
      trianglesPerPass: [],
      reactivatedPerPass: [],
    }
  }
  edge(i, j) {
    for (let e = this.head[i]; e >= 0; e = this.link[e]) if (this.faces[next(e)] === j) return e
    return -1
  }
  interior(i) {
    return this.head[i] !== -1 && this.degree[i] === 0
  }
  score(i, k, j) {
    normal(this.p, i, k, j, this.dir)
    if (
      dot(this.n, k, this.dir) < 0 ||
      this.interior(k) ||
      this.edge(i, k) >= 0 ||
      this.edge(k, j) >= 0
    )
      return 0
    return 1 + (this.edge(k, i) >= 0) + (this.edge(j, k) >= 0)
  }
  add(i, j, k, seed) {
    const e = this.length
    if (e === this.faces.length) {
      this.faces = grow(this.faces)
      this.open = grow(this.open)
      this.link = grow(this.link)
      this.centers = grow(this.centers)
    }
    this.faces[e] = i
    this.faces[e + 1] = j
    this.faces[e + 2] = k
    this.centers.set(this.center, e)
    this.length += 3
    // Stream completed batches without exposing mutable front storage.
    if (this.options.onBatch && this.length % BATCH_SIZE === 0) {
      this.options.onBatch(this.faces.slice(this.length - BATCH_SIZE, this.length))
    }
    if (seed) this.stats.seeds++
    else this.stats.joins++
    for (let t = e; t < e + 3; t++) {
      const a = this.faces[t],
        b = this.faces[next(t)],
        rev = this.edge(b, a)
      this.link[t] = this.head[a]
      this.head[a] = t
      if (rev >= 0) {
        this.open[rev] = 0
        this.degree[a]--
        this.degree[b]--
        this.stats.boundaryEdges--
        if (seed || t !== e + 2) this.stats.glues++
      } else {
        this.open[t] = 1
        this.degree[a]++
        this.degree[b]++
        this.stats.boundaryEdges++
      }
    }
  }
  seed(i) {
    const { p, n, r, grid, dir } = this
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2]
    const count = grid.query(x, y, z, 2 * r)
    const ids = []
    for (let t = 0; t < count; t++) {
      const j = grid.buf[t]
      if (i !== j && !this.interior(j)) ids.push(j)
    }
    const dist = (j) => (p[3 * j] - x) ** 2 + (p[3 * j + 1] - y) ** 2 + (p[3 * j + 2] - z) ** 2
    ids.sort((a, b) => dist(a) - dist(b))
    const limit = Math.min(ids.length, this.options.seedNeighbors)
    for (let a = 0; a < limit; a++)
      for (let b = a + 1; b < limit; b++) {
        let j = ids[a],
          k = ids[b]
        normal(p, i, j, k, dir)
        const u = dot(n, i, dir),
          v = dot(n, j, dir),
          w = dot(n, k, dir)
        if (u < 0 && v < 0 && w < 0) [j, k] = [k, j]
        else if (!(u > 0 && v > 0 && w > 0)) continue
        // i is unused, so only j->k can already exist.
        if (this.edge(j, k) < 0 && emptyCenter(this, i, j, k)) {
          this.add(i, j, k, true)
          return true
        }
      }
    return false
  }
  findSeed() {
    const { start, ids } = this.grid,
      { p, n } = this
    cells: while (this.cursor < start.length - 1) {
      const lo = start[this.cursor++],
        hi = start[this.cursor]
      if (lo === hi) continue
      let x = 0,
        y = 0,
        z = 0,
        u = 0,
        v = 0,
        w = 0
      for (let t = lo; t < hi; t++) {
        const i = ids[t]
        if (this.head[i] >= 0) continue cells
        x += p[i * 3]
        y += p[i * 3 + 1]
        z += p[i * 3 + 2]
        u += n[i * 3]
        v += n[i * 3 + 1]
        w += n[i * 3 + 2]
      }
      x /= hi - lo
      y /= hi - lo
      z /= hi - lo
      let best = -Infinity,
        id = ids[lo]
      for (let t = lo; t < hi; t++) {
        const a = ids[t] * 3
        const h = (p[a] - x) * u + (p[a + 1] - y) * v + (p[a + 2] - z) * w
        if (h > best) {
          best = h
          id = ids[t]
        }
      }
      if (this.seed(id)) return true
    }
    return false
  }
  pass(r) {
    this.r = r
    this.grid = new Grid(this.p, 2 * r)
    this.cursor = 0
    const old = this.length
    let reactivated = 0
    // All remaining edges of a face share its new ball. Reactivate the
    // whole old frontier before processing it, preserving creation order.
    const active = new Uint8Array(old / 3)
    for (let t = 0; t < old; t += 3) {
      const num = this.open[t] + this.open[t + 1] + this.open[t + 2]
      if (num && emptyCenter(this, this.faces[t], this.faces[t + 1], this.faces[t + 2])) {
        this.centers.set(this.center, t)
        active[t / 3] = 1
        reactivated += num
      }
    }
    let e = 0
    do {
      for (; e < this.length; e++) {
        if (!this.open[e]) continue
        const base = e - (e % 3)
        if (e < old && !active[base / 3]) continue
        const i = this.faces[e],
          j = this.faces[next(e)],
          o = this.faces[next(next(e))]
        this.stats.pivots++
        const k = pivot(this, i, j, o, base)
        if (k >= 0 && this.score(i, k, j)) this.add(i, k, j, false)
      }
    } while (this.stats.seeds < this.options.maxSeeds && this.findSeed())
    this.stats.trianglesPerPass.push((this.length - old) / 3)
    this.stats.reactivatedPerPass.push(reactivated)
  }
}

export function reconstruct(
  positions,
  normals,
  radii,
  { maxSeeds = Infinity, seedNeighbors = 100, onBatch } = {},
) {
  if (onBatch !== undefined && typeof onBatch !== 'function')
    throw new TypeError('Expected onBatch to be a function')
  const p = positions instanceof Float64Array ? positions : Float64Array.from(positions)
  const n = Float64Array.from(normals)
  if (
    p.length % 3 ||
    p.length !== n.length ||
    !p.every(Number.isFinite) ||
    !n.every(Number.isFinite)
  )
    throw new TypeError('Expected matching flat arrays of finite xyz triples')
  const rs = typeof radii === 'number' ? [radii] : Array.from(radii)
  if (
    !rs.length ||
    rs.some((r) => !(r > 0 && Number.isFinite(r) && r * r > 0 && Number.isFinite(r * r)))
  )
    throw new RangeError('Expected positive finite radii with representable squares')
  for (const v of [maxSeeds, seedNeighbors])
    if (v !== Infinity && (!Number.isSafeInteger(v) || v < 0))
      throw new RangeError('Seed limits must be nonnegative integers or Infinity')
  for (let i = 0; i < n.length; i += 3) {
    const d = Math.hypot(n[i], n[i + 1], n[i + 2])
    if (d) {
      n[i] /= d
      n[i + 1] /= d
      n[i + 2] /= d
    }
  }
  const st = new State(p, n, { maxSeeds, seedNeighbors, onBatch })
  for (const r of rs.sort((a, b) => a - b)) st.pass(r)
  const tail = st.length % BATCH_SIZE
  if (onBatch && tail) onBatch(st.faces.slice(st.length - tail, st.length))
  return { triangles: st.faces.slice(0, st.length), stats: st.stats }
}
