/**
 * Longest the app waits for a hosted session to stop. Guests are told at the
 * start of the stop, so this only bounds the wait for one who never answers.
 */
export const HOST_STOP_LIMIT_MS = 1500

export interface QuitGuardOptions {
  /** Whether a session is hosted right now. */
  hosting: () => boolean
  stop: () => Promise<void>
  /** Quits the app, which raises the quit signal again. */
  quit: () => void
  limitMs: number
}

/**
 * Handler for the app's quit signal. While a session is hosted it holds the
 * quit back until the session has stopped, so the other players hear that the
 * host ended it, whichever way the app was closed.
 */
export function createQuitGuard({ hosting, stop, quit, limitMs }: QuitGuardOptions):
(event: { preventDefault: () => void }) => void {
  let stopping = false
  /** Lets one signal through: the guard's own quit. */
  let release = false

  return event => {
    if (release) {
      release = false
      return
    }
    // `hosting` may already be false while the stop is still running.
    if (!stopping && !hosting()) return
    event.preventDefault()
    if (stopping) return
    stopping = true

    const finish = (): void => {
      if (!stopping) return
      stopping = false
      clearTimeout(timer)
      release = true
      quit()
    }
    const timer = setTimeout(finish, limitMs)
    // The app is leaving either way, so a failed stop only ends the wait.
    void (async () => stop())().then(finish, finish)
  }
}
