import type * as THREE from 'three'

/** Queries in flight at most; the GPU answers a few frames late. */
const MAX_PENDING = 6

interface TimerExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

/** Measures how long the GPU spends on a stretch of drawing, without ever waiting for it. */
export class GpuTimer {
  private readonly gl: WebGL2RenderingContext
  private readonly ext: TimerExt | null
  private readonly pending: WebGLQuery[] = []
  private open = false

  constructor(renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null
  }

  begin(): void {
    if (!this.ext || this.open || this.pending.length >= MAX_PENDING) return
    const query = this.gl.createQuery()
    if (!query) return
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query)
    this.pending.push(query)
    this.open = true
  }

  end(): void {
    if (!this.ext || !this.open) return
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
    this.open = false
  }

  /** GPU time of the newest frame that has reported since the last call, ms, or null. */
  read(): number | null {
    if (!this.ext) return null
    const { gl } = this
    // Clocks changed mid-measurement: whatever is in flight is meaningless.
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean
    let ms: number | null = null
    while (this.pending.length > (this.open ? 1 : 0)) {
      const query = this.pending[0]!
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break
      if (!disjoint) ms = (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6
      gl.deleteQuery(query)
      this.pending.shift()
    }
    return ms
  }

  dispose(): void {
    this.end()
    for (const query of this.pending) this.gl.deleteQuery(query)
    this.pending.length = 0
  }
}
