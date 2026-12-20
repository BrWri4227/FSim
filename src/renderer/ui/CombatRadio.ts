interface RadioCall {
  text: string
  key?: string
  expires: number
}

export class CombatRadio {
  private queue: RadioCall[] = []
  private until = 0

  constructor(private present: (text: string) => void) {}

  submit(now: number, text: string, urgent = false, key?: string): void {
    if (key) this.queue = this.queue.filter(call => call.key !== key)
    const call = { text, key, expires: key ? now + 8 : Infinity }
    if (urgent) {
      this.play(now, call)
      return
    }
    if (this.queue.length >= 16) this.queue.shift()
    this.queue.push(call)
    this.tick(now)
  }

  tick(now: number): void {
    if (now < this.until) return
    this.queue = this.queue.filter(call => call.expires > now)
    const next = this.queue.shift()
    if (next) this.play(now, next)
  }

  private play(now: number, call: RadioCall): void {
    this.until = now + 3
    this.present(call.text)
  }
}
