/** Names, scores and relay messages are data, even on a private network. */
export function pilotText(value: string, color?: string): HTMLSpanElement {
  const span = document.createElement('span')
  span.textContent = value
  if (color) span.style.color = color
  return span
}
