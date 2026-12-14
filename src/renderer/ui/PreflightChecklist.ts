import type { Checklist } from '../mission/Checklist'
import { button, element } from './PilotOptions'

/**
 * Clickable preflight checklist panel. It redraws from the live checklist, so
 * it always agrees with the cockpit, and hiding it for the pause menu keeps
 * its progress.
 */
export class PreflightChecklist {
  private el: HTMLDivElement
  private list: HTMLDivElement
  private closeTimer: ReturnType<typeof setTimeout> | null = null
  private lastSignature = ''

  constructor(private checklist: Checklist, private onClosed: () => void) {
    this.el = element('div', '', 'position:fixed;left:24px;top:22%;z-index:8000;background:#04140cee;border:1px solid #358263;padding:12px 14px;font:12px/1.6 monospace;color:#ceffde;min-width:280px')
    const title = element('div', 'PREFLIGHT CHECKLIST', 'color:#aaffcc;letter-spacing:2px;margin-bottom:6px;font-weight:bold')
    this.list = element('div')
    const skip = button('SKIP TO READY', () => {
      this.checklist.skip()
      this.update()
    })
    skip.style.marginTop = '8px'
    this.el.append(title, this.list, skip)
    document.body.append(this.el)
    this.update()
  }

  /** Call a few times a second. Rebuilds only when something changed. */
  update(): void {
    const c = this.checklist
    const signature = c.items.map(i => (c.isDone(i) ? '1' : '0') + c.label(i)).join('|')
    if (signature === this.lastSignature) return
    this.lastSignature = signature
    this.list.replaceChildren()
    for (const item of c.items) {
      const done = c.isDone(item)
      const row = element('div', (done ? '[x] ' : '[ ] ') + c.label(item),
        `cursor:pointer;color:${done ? '#5dff9e' : '#ffe08a'};padding:2px 0`)
      row.onclick = () => {
        c.complete(item)
        this.update()
      }
      this.list.append(row)
    }
    if (c.allDone && this.closeTimer === null) {
      this.list.append(element('div', 'READY — release brakes and advance throttle', 'color:#5dff9e;margin-top:6px'))
      this.closeTimer = setTimeout(() => this.dispose(), 2500)
    }
  }

  setVisible(visible: boolean): void {
    this.el.style.display = visible ? '' : 'none'
  }

  dispose(): void {
    if (this.closeTimer !== null) clearTimeout(this.closeTimer)
    if (!this.el.isConnected) return
    this.el.remove()
    this.onClosed()
  }
}
