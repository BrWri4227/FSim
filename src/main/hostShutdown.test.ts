import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQuitGuard, HOST_STOP_LIMIT_MS } from './hostShutdown'

/** An app whose quit signal goes through the guard, as Electron's `before-quit` does. */
function setup(opts: { hosting?: boolean; stop?: () => Promise<void> } = {}) {
  const log: string[] = []
  let finishStop = (): void => {}
  const stop = vi.fn(opts.stop ?? (() => {
    log.push('stop')
    return new Promise<void>(resolve => {
      finishStop = () => { log.push('stopped'); resolve() }
    })
  }))
  /** Returns whether the signal was held back. */
  const signal = (): boolean => {
    const preventDefault = vi.fn()
    guard({ preventDefault })
    return preventDefault.mock.calls.length > 0
  }
  const quit = vi.fn(() => { log.push(signal() ? 'held' : 'quit') })
  // `hosting` stays true after the stop: the guard must know its own quit without it.
  const guard = createQuitGuard({ hosting: () => opts.hosting ?? true, stop, quit, limitMs: HOST_STOP_LIMIT_MS })
  return { log, stop, quit, signal, finishStop: () => finishStop() }
}

describe('createQuitGuard', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('stops the hosted session before the app quits', async () => {
    const app = setup()
    expect(app.signal()).toBe(true)
    await vi.advanceTimersByTimeAsync(100)
    expect(app.log).toEqual(['stop'])

    app.finishStop()
    await vi.advanceTimersByTimeAsync(0)
    expect(app.log).toEqual(['stop', 'stopped', 'quit'])

    // The time limit must not fire a second quit afterwards.
    await vi.advanceTimersByTimeAsync(HOST_STOP_LIMIT_MS * 2)
    expect(app.quit).toHaveBeenCalledTimes(1)
  })

  it('two quit signals stop the session once', async () => {
    const app = setup()
    expect(app.signal()).toBe(true)
    expect(app.signal()).toBe(true)
    app.finishStop()
    await vi.advanceTimersByTimeAsync(HOST_STOP_LIMIT_MS * 2)
    expect(app.stop).toHaveBeenCalledTimes(1)
    expect(app.log).toEqual(['stop', 'stopped', 'quit'])
  })

  it('quits after 1.5 seconds when the session does not stop', async () => {
    const app = setup()
    app.signal()
    await vi.advanceTimersByTimeAsync(1499)
    expect(app.quit).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(app.log).toEqual(['stop', 'quit'])

    // A stop that finishes late changes nothing.
    app.finishStop()
    await vi.advanceTimersByTimeAsync(0)
    expect(app.quit).toHaveBeenCalledTimes(1)
  })

  it('quits at once when the stop fails', async () => {
    const stops = [
      () => Promise.reject(new Error('stop failed')),
      () => { throw new Error('stop failed') },
    ]
    for (const stop of stops) {
      const app = setup({ stop })
      expect(app.signal()).toBe(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(app.log).toEqual(['quit'])
    }
  })

  it('quits at once when nothing is hosted', () => {
    const app = setup({ hosting: false })
    expect(app.signal()).toBe(false)
    expect(app.stop).not.toHaveBeenCalled()
    expect(app.quit).not.toHaveBeenCalled()
  })
})
