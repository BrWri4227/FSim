/**
 * The pause between a CAS tasking's damage report and the next tasking. Sim
 * time, so pause holds it, and counted afresh for each report generation.
 */
import type { CasBda } from './CasBda'

export const RETASK_PAUSE_SEC = 2
/** Absorbs rounding in the summed sim steps. */
const EPSILON_SEC = 1e-9

export class CasRetask {
  private waiting: { generation: number; sinceSec: number } | null = null

  due(nowSec: number, report: Pick<CasBda, 'generation' | 'taskReported'>): boolean {
    if (!report.taskReported) {
      this.waiting = null
      return false
    }
    if (this.waiting?.generation !== report.generation) {
      this.waiting = { generation: report.generation, sinceSec: nowSec }
    }
    return nowSec - this.waiting.sinceSec >= RETASK_PAUSE_SEC - EPSILON_SEC
  }
}
