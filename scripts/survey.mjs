// Read only the intersecting COPC hierarchy pages and LAZ chunks for each
// FIELDViewR crop. These surveys have LAS 1.4 format 7 and US survey feet.
import { openSync, readSync, closeSync } from 'node:fs'
const foot = 1200 / 3937

export function crop(path, laz, origin, width, cell) {
  const fd = openSync(path, 'r')
  function read(at, size) {
    const b = Buffer.alloc(size)
    if (readSync(fd, b, 0, size, at) !== size) throw Error('Truncated COPC file')
    return b
  }
  try {
    const header = read(0, 589)
    const format = header[104] & 63,
      stride = header.readUInt16LE(105)
    if (header.toString('ascii', 377, 381) !== 'copc' || format !== 7)
      throw Error('Expected FIELDViewR COPC format 7')
    const xyz = (at) => [0, 8, 16].map((d) => header.readDoubleLE(at + d))
    const half = header.readDoubleLE(453),
      low = xyz(429).map((x) => x - half)
    const scale = xyz(131),
      offset = xyz(155).map((x, i) => x - origin[i])
    const span = [width, width, width * 0.55]
    const points = [],
      seen = new Set()
    function chunk(at, size, count) {
      const decoder = new laz.ChunkDecoder()
      const src = laz._malloc(size),
        dest = laz._malloc(stride)
      try {
        laz.HEAPU8.set(read(at, size), src)
        decoder.open(format, stride, src)
        let view = new DataView(laz.HEAPU8.buffer, dest, stride)
        for (let t = 0; t < count; t++) {
          decoder.getPoint(dest)
          if (view.buffer !== laz.HEAPU8.buffer)
            view = new DataView(laz.HEAPU8.buffer, dest, stride)
          const x = (view.getInt32(0, true) * scale[0] + offset[0]) * foot
          const y = (view.getInt32(4, true) * scale[1] + offset[1]) * foot
          const z = (view.getInt32(8, true) * scale[2] + offset[2]) * foot
          if (
            Math.abs(x) > width ||
            Math.abs(y) > width ||
            Math.abs(z) > span[2] ||
            view.getUint8(16) === 7
          )
            continue
          const key =
            Math.floor(x / cell) + 4096 * (Math.floor(y / cell) + 4096 * Math.floor(z / cell))
          if (seen.has(key)) continue
          seen.add(key)
          points.push(
            x,
            y,
            z,
            view.getUint16(30, true),
            view.getUint16(32, true),
            view.getUint16(34, true),
          )
        }
      } finally {
        decoder.delete()
        laz._free(dest)
        laz._free(src)
      }
    }
    function page(at, len) {
      const b = read(at, len)
      for (let i = 0; i < len; i += 32) {
        const side = (2 * half) / 2 ** b.readInt32LE(i)
        if (
          origin.some(
            (v, k) =>
              Math.abs(low[k] + (b.readInt32LE(i + 4 + 4 * k) + 0.5) * side - v) >
              side / 2 + span[k] / foot,
          )
        )
          continue
        const pos = Number(b.readBigUInt64LE(i + 16)),
          size = b.readInt32LE(i + 24),
          n = b.readInt32LE(i + 28)
        if (n === -1) page(pos, size)
        else if (n > 0) chunk(pos, size, n)
      }
    }
    page(Number(header.readBigUInt64LE(469)), Number(header.readBigUInt64LE(477)))
    if (!points.length) throw Error('Empty crop')
    const p = new Float32Array(points.length / 2),
      rgb = new Uint8Array(p.length)
    let max = 0
    for (let i = 0; i < p.length; i++) {
      const j = (i % 3) + 6 * Math.floor(i / 3)
      p[i] = points[j]
      max = Math.max(max, points[j + 3])
    }
    for (let i = 0; i < p.length; i++)
      rgb[i] = points[(i % 3) + 6 * Math.floor(i / 3) + 3] >> (max > 255 ? 8 : 0)
    return { p, rgb }
  } finally {
    closeSync(fd)
  }
}
