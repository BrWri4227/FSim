// Launches release/win-unpacked under the Chromium debugger for the development
// checks in this folder, so the game itself carries no test code.
const { spawn, execFileSync } = require('child_process')
const fs = require('fs')
const net = require('net')
const os = require('os')
const path = require('path')

const exe = path.join(__dirname, '../../release/win-unpacked/FSim.exe')

const sleep = ms => new Promise(done => setTimeout(done, ms))

async function until(what, probe, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs
  for (;;) {
    const value = await probe().catch(() => null)
    if (value) return value
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await sleep(200)
  }
}

const freePort = () => new Promise(done => {
  const server = net.createServer()
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => done(port))
  })
})

async function connect(url) {
  const socket = new WebSocket(url)
  await new Promise((done, fail) => {
    socket.onopen = done
    socket.onerror = () => fail(new Error('debugger connection failed'))
  })
  let nextId = 0
  const waiting = new Map()
  const listeners = []
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (!message.id) {
      for (const listener of listeners) listener(message)
      return
    }
    const call = waiting.get(message.id)
    waiting.delete(message.id)
    if (message.error) call.fail(new Error(message.error.message))
    else call.done(message.result)
  }
  // A game that exits mid-check fails the check instead of leaving it waiting.
  let closed = false
  socket.onclose = () => {
    closed = true
    for (const call of waiting.values()) call.fail(new Error('the game closed the debugger connection'))
    waiting.clear()
  }
  const send = (method, params = {}) => new Promise((done, fail) => {
    if (closed) return fail(new Error('the game has closed'))
    waiting.set(++nextId, { done, fail })
    socket.send(JSON.stringify({ id: nextId, method, params }))
  })
  const evaluate = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  return { send, evaluate, on: listener => listeners.push(listener), close: () => socket.close() }
}

/**
 * Start the packaged game with a throwaway profile and connect to its window.
 * close() shuts down the game this call started, and nothing else.
 */
async function launchGame(extraArgs = []) {
  if (!fs.existsSync(exe)) throw new Error(`No package at ${exe}. Run npm run build && npm run dist:win.`)
  const port = await freePort()
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fsim-radio-smoke-'))
  // A throwaway profile keeps the player's saves untouched. The dead update feed
  // stops this build downloading or installing a release over the real install.
  const child = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, ...extraArgs], {
    env: { ...process.env, FSIM_UPDATE_FEED: 'http://127.0.0.1:9/' },
    stdio: 'ignore',
  })
  const exited = new Promise(done => child.once('exit', done))
  let page = null
  const close = async () => {
    if (page && child.exitCode === null) {
      await page.evaluate('setTimeout(() => window.close(), 100)').catch(() => {})
      await Promise.race([exited, sleep(8000)])
    }
    page?.close()
    if (child.exitCode === null) {
      // Only the process tree this script started.
      try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* gone */ }
      await exited
    }
    await sleep(500)
    try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* still locked; it is in the temp folder */ }
  }
  try {
    const target = await until('the game window', async () => {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      return list.find(t => t.type === 'page' && t.url.startsWith('file:'))
    })
    page = await connect(target.webSocketDebuggerUrl)
  } catch (err) {
    await close()
    throw err
  }
  return { page, exited, close }
}

module.exports = { exe, sleep, until, launchGame }
