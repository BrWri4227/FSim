#!/usr/bin/env node
// Development smoke test for the packaged radio. It drives release/win-unpacked
// over the Chromium debugger, so the game itself carries no test code.
//
//   node tools/radio-smoke/run.cjs              run the checks, print evidence
//   node tools/radio-smoke/run.cjs --listen     open the game with a listening panel
//   --out <file>          also write the evidence JSON
//   --screenshot <file>   save a picture of the panel
const fs = require('fs')
const path = require('path')
const { exe, sleep, until, launchGame } = require('./game.cjs')

const root = path.resolve(__dirname, '../..')
const args = process.argv.slice(2)
const option = name => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const listen = args.includes('--listen')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/renderer/audio/radioManifest.json'), 'utf8'))

async function main() {
  // Muted unless someone is listening; the signal is still measured in the audio graph.
  const game = await launchGame(listen ? [] : ['--mute-audio', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion'])
  const { page, exited } = game
  try {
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
    if (!report.passed) process.exitCode = 1
  } finally {
    await game.close()
  }
}

main().catch(err => {
  console.error(err.message)
  process.exitCode = 1
})
