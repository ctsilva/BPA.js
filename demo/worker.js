import { estimate } from './normals.js'
import { reconstruct } from '../index.js'

self.onmessage = ({ data: { p, n, radii, search } }) => {
  try {
    if (!n) {
      const start = performance.now()
      n = estimate(p, search)
      postMessage({ n, normalTime: performance.now() - start })
    }
    const start = performance.now()
    const { stats } = reconstruct(p, n, radii, {
      onBatch: (batch) => postMessage({ batch }, [batch.buffer]),
    })
    postMessage({ stats, time: performance.now() - start })
  } catch (error) {
    postMessage({ error: error.message })
  }
}
