import { element } from './PilotOptions'
import type { RecommendedPick } from '../mission/recommendations'

/** One button per recommended pick. `refresh` re-marks the one that is on the jet now. */
export function missionPickButtons(
  picks: readonly RecommendedPick[],
  isEquipped: (pick: RecommendedPick) => boolean,
  choose: (pick: RecommendedPick) => void,
): { row: HTMLDivElement; refresh: () => void } {
  const row = element('div', '',
    'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:8px;width:100%')
  const buttons = picks.map(pick => {
    const node = element('button', '',
      'padding:10px 12px;font:11px monospace;text-align:left;cursor:pointer;border:1px solid #226644')
    const title = element('div', pick.label, 'font-weight:bold;letter-spacing:0.5px')
    node.append(title, element('div', pick.reason, 'font-size:10px;color:#88bb88;margin-top:4px;line-height:1.45'))
    node.onclick = () => choose(pick)
    row.appendChild(node)
    return { pick, node, title }
  })
  const refresh = (): void => {
    for (const { pick, node, title } of buttons) {
      const on = isEquipped(pick)
      node.setAttribute('aria-pressed', String(on))
      node.style.borderColor = on ? '#00ff88' : '#226644'
      node.style.background = on ? '#0f2a1a' : '#0a150a'
      title.style.color = on ? '#00ff88' : '#ffe66d'
      title.textContent = pick.label + (on ? ' · Equipped' : '')
    }
  }
  refresh()
  return { row, refresh }
}
