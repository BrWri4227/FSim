import { expect, it } from 'vitest'
import { HUD } from './HUD'

it('makes room for the newest caption, never at the cost of a higher priority', () => {
  const hud: HUD = Object.assign(Object.create(HUD.prototype), { captions: [] })
  hud.showCaption('PULL UP', 3)
  for (const text of ['Two: Fox 2', 'Two: Guns', 'AWACS: Incoming missile']) hud.showCaption(text, 2)
  expect(hud['captions'].map(c => c.text)).toEqual(['PULL UP', 'AWACS: Incoming missile', 'Two: Guns'])
})

/** Boxes behind the captions, as left/right edges, for a caption list drawn at an anchor. */
function captionBoxes(align: 'center' | 'right', x: number): { left: number; right: number }[] {
  const boxes: { left: number; right: number }[] = []
  const ctx = {
    save() {}, restore() {}, fillText() {},
    measureText: (t: string) => ({ width: t.length * 9 }),
    fillRect: (left: number, _y: number, w: number) => { boxes.push({ left, right: left + w }) },
  } as unknown as CanvasRenderingContext2D
  const hud: HUD = Object.assign(Object.create(HUD.prototype), { captions: [] })
  hud.showCaption('INCOMING', 3)
  hud.showCaption('AWACS: Bandit, BRA 002 for 21, angels 16', 2)
  hud['drawCaptions'](ctx, x, 500, 1, align)
  return boxes
}

it('keeps cockpit captions against the right edge, clear of the HUD glass', () => {
  const boxes = captionBoxes('right', 1900)
  expect(boxes).toHaveLength(2)
  for (const b of boxes) {
    expect(b.right).toBe(1900)
    // The glass spans roughly the middle third of a 1920 px screen.
    expect(b.left).toBeGreaterThan(1280)
  }
})

it('centres captions in the outside view', () => {
  for (const b of captionBoxes('center', 960)) expect((b.left + b.right) / 2).toBe(960)
})
