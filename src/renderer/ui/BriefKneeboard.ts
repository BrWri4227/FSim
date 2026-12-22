/**
 * The 9-line as a kneeboard card: a row per line that fills in as the line is
 * delivered, with the restrictions and remarks under it. It is display only and
 * takes no pointer input, so it never stands between the pilot and the controls.
 *
 * Every string goes in through textContent: authored text is never markup.
 */
import { briefRestrictions, type BriefLine, type CasBrief } from '../mission/cas/Brief'

/** What the card reads from the brief as it goes on the air (BriefSequencer). */
export interface KneeboardState {
  readonly lines: readonly BriefLine[]
  readonly delivered: readonly BriefLine[]
  readonly onAir: BriefLine | null
}

export interface KneeboardRow {
  number: number
  label: string
  /** Null until the line has been delivered. */
  value: string | null
  onAir: boolean
}

export function kneeboardRows({ lines, delivered, onAir }: KneeboardState): KneeboardRow[] {
  const heard = new Set(delivered.map(line => line.number))
  return lines.map(line => ({
    number: line.number,
    label: line.label,
    value: heard.has(line.number) ? line.value : null,
    onAir: onAir?.number === line.number,
  }))
}

const PENDING = '· · ·'

function make(css: string, text = ''): HTMLDivElement {
  const el = document.createElement('div')
  el.style.cssText = css
  el.textContent = text
  return el
}

const HEADING = 'margin-top:0.6em;border-top:1px solid #358263;padding-top:0.3em;color:#8dffbe;font-weight:bold;letter-spacing:1px'
const ROW = 'display:grid;grid-template-columns:1.2em 6.8em 1fr;column-gap:0.4em;padding:0 3px'
/**
 * As wide as the space right of the chase view's altitude tape and radar scope
 * (HUD.ts places both from the middle of the window), so it covers neither.
 */
const WIDTH = 'clamp(190px, calc(50vw - clamp(170px, 24vw, 370px) - 70px), 340px)'

export class BriefKneeboard {
  /** Hidden until the pilot opens it. */
  private open = false
  private suppressed = false
  private readonly root: HTMLDivElement
  private readonly rows = make('')

  constructor(brief: CasBrief, hint: string, host: HTMLElement = document.body) {
    this.root = make('position:fixed;right:8px;bottom:8px;z-index:6000;pointer-events:none;' +
      `width:${WIDTH};max-height:calc(100vh - 16px);overflow:hidden;box-sizing:border-box;` +
      'background:#04140ce8;color:#ceffde;border:1px solid #358263;padding:8px;' +
      'font:clamp(10px,1.45vh,13px)/1.45 monospace')
    this.root.append(
      make('color:#8dffbe;font-weight:bold;letter-spacing:1px;margin-bottom:0.3em', `${brief.jtac} · 9-LINE`),
      this.rows,
      make(HEADING, 'RESTRICTIONS'),
      ...briefRestrictions(brief).map(text => make('color:#ffc070', text)),
      make(HEADING, 'REMARKS'),
      ...brief.remarks.map(text => make('', text)),
      make('font-weight:bold', `Laser code ${brief.laserCode}`),
      make('margin-top:0.6em;color:#6fae8c', hint),
    )
    this.root.hidden = true
    host.append(this.root)
  }

  get visible(): boolean { return !this.root.hidden }

  update(state: KneeboardState): void {
    this.rows.replaceChildren(...kneeboardRows(state).map(row => {
      const el = make(ROW + (row.onAir ? ';background:#1d5a3c;color:#fff' : ''))
      el.append(
        make('color:#6fae8c', String(row.number)),
        make('color:#8fcfac', row.label),
        make(row.value === null ? 'color:#48705c' : 'font-weight:bold', row.value ?? PENDING),
      )
      return el
    }))
  }

  toggle(): void {
    this.open = !this.open
    this.apply()
  }

  /** Put the card away while something else has the screen, without closing it. */
  setSuppressed(suppressed: boolean): void {
    if (suppressed === this.suppressed) return
    this.suppressed = suppressed
    this.apply()
  }

  dispose(): void { this.root.remove() }

  private apply(): void { this.root.hidden = !this.open || this.suppressed }
}
