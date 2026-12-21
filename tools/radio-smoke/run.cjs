#!/usr/bin/env node
// Development smoke test for the packaged radio. It drives release/win-unpacked
// over the Chromium debugger, so the game itself carries no test code.
//
//   node tools/radio-smoke/run.cjs              run the checks, print evidence
//   node tools/radio-smoke/run.cjs --listen     open the game with a listening panel
//   --out <file>          also write the evidence JSON
//   --screenshot <file>   save a picture of the panel
const { spawn, execFileSync } = require('child_process')
const fs = require('fs')
const net = require('net')
const os = require('os')
const path = require('path')

const root = path.resolve(__dirname, '../..')
const args = process.argv.slice(2)
const option = name => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const listen = args.includes('--listen')
const exe = path.join(root, 'release/win-unpacked/FSim.exe')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/renderer/audio/radioManifest.json'), 'utf8'))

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
  const send = (method, params = {}) => new Promise((done, fail) => {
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

async function main() {
  if (!fs.existsSync(exe)) throw new Error(`No package at ${exe}. Run npm run build && npm run dist:win.`)
  const port = await freePort()
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fsim-radio-smoke-'))
  // A throwaway profile keeps the player's saves untouched. The dead update feed
  // stops this build downloading or installing a release over the real install.
  const child = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`], {
    env: { ...process.env, FSIM_UPDATE_FEED: 'http://127.0.0.1:9/' },
    stdio: 'ignore',
  })
  const exited = new Promise(done => child.once('exit', done))
  try {
    const target = await until('the game window', async () => {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      return list.find(t => t.type === 'page' && t.url.startsWith('file:'))
    })
    const page = await connect(target.webSocketDebuggerUrl)
    const requests = new Set()
    page.on(message => {
      if (message.method === 'Network.requestWillBeSent') requests.add(message.params.request.url)
    })
    await page.send('Runtime.enable')
    await page.send('Network.enable')

    // The game's AudioManager exists only during a flight: start a free flight.
    await until('the main menu', () => page.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find(b => b.textContent.includes('FREE FLIGHT'))
      button?.click()
      return !!button
    })()`))
    await until('the flight audio', async () => {
      const { result: proto } = await page.send('Runtime.evaluate', { expression: 'Object.prototype' })
      const { objects } = await page.send('Runtime.queryObjects', { prototypeObjectId: proto.objectId })
      const { result } = await page.send('Runtime.callFunctionOn', {
        objectId: objects.objectId,
        returnByValue: true,
        functionDeclaration: `function () {
          window.__gameAudio = this.find(o => Object.prototype.hasOwnProperty.call(o, 'radioBus') &&
            typeof o.createRadioVoice === 'function')
          return !!window.__gameAudio
        }`,
      })
      await page.send('Runtime.releaseObject', { objectId: objects.objectId })
      return result.value
    })
    await sleep(2000)
    for (const type of ['keyDown', 'keyUp']) {
      await page.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    }
    await page.evaluate(fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8'))
    await page.evaluate(`radioSmoke.setup(${JSON.stringify(manifest)})`)

    if (listen) {
      await page.evaluate('radioSmoke.panel()')
      console.log('Listening panel is open in FSim. Close the FSim window when you are done.')
      await exited
      return
    }

    await page.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    })
    await page.evaluate('radioSmoke.panel()')
    const report = await page.evaluate('radioSmoke.run()')
    report.packageExe = exe
    report.requests = [...requests].filter(url => url.includes('/radio/'))
    report.nonLocalRequests = [...requests].filter(url => !/^(file|data|blob):/.test(url))
    console.log(JSON.stringify(report, null, 2))
    const out = option('--out')
    if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n')
    const shot = option('--screenshot')
    if (shot) {
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(shot, Buffer.from(data, 'base64'))
    }
    await page.evaluate('setTimeout(() => window.close(), 100)')
    await Promise.race([exited, sleep(8000)])
    page.close()
    if (!report.passed) process.exitCode = 1
  } finally {
    if (child.exitCode === null) {
      // Only the process tree this script started.
      try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* gone */ }
      await exited
    }
    await sleep(500)
    try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* still locked; it is in the temp folder */ }
  }
}

main().catch(err => {
  console.error(err.message)
  process.exitCode = 1
})
