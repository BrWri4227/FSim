#!/usr/bin/env node
// Flies Open Field in the packaged game and records the 9-line: the nine lines
// in order, an urgent call over one of them, "say again" and the end of the
// session. Menus and keys are driven as a player would drive them, from the card
// through the briefing and loadout screens; the urgent call is handed to the
// session's radio so it lands on a chosen line. Nobody flies the jet, so it is
// made invincible against the gun at the target. The JTAC's mark calls share the
// radio and are left out of the brief checks. The game is muted: the sound itself
// needs a person to listen to it.
//
//   node tools/radio-smoke/brief.cjs
//   --out <file>          also write the evidence JSON
//   --screenshot <file>   save a picture taken while a line is on the air
const fs = require('fs')
const path = require('path')
const { exe, sleep, until, launchGame } = require('./game.cjs')

const root = path.resolve(__dirname, '../..')
const args = process.argv.slice(2)
const option = name => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/renderer/audio/radioManifest.json'), 'utf8'))
const briefClips = manifest.clips.filter(c => c.id.startsWith('jtac.brief_open_field_'))
const LINES = briefClips.map(c => `Axe 21: ${c.phrase}`)
const URGENT = 'AWACS: Incoming missile'
/** Other radio calls are captioned; the brief is not. */
const URGENT_CAPTION = `CAUTION  ${URGENT}`

/** Runs in the game page before the flight: notes drawn comms text and clip playback. */
function watch(clips) {
  const log = []
  const now = () => Math.round(performance.now())
  const drawn = new Map()
  const fillText = CanvasRenderingContext2D.prototype.fillText
  CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
    // Anywhere in the string, so a captioned copy ("CAUTION  Axe 21: ...") is seen too.
    if (typeof text === 'string' && /(Axe 21|AWACS): /.test(text)) {
      const t = now()
      if (!drawn.has(text) || t - drawn.get(text) > 500) log.push({ t, kind: 'drawn', text })
      drawn.set(text, t)
    }
    return fillText.call(this, text, ...rest)
  }
  const { start, stop } = AudioBufferSourceNode.prototype
  AudioBufferSourceNode.prototype.start = function (...a) {
    const clip = this.buffer && clips.find(c => Math.abs(this.buffer.duration - c.durationSec) < 0.003)
    if (clip) {
      log.push({ t: now(), kind: 'audio', clip: clip.id })
      this.clip = clip.id
      this.addEventListener('ended', () => {
        this.over = true
        if (!this.cut) log.push({ t: now(), kind: 'ended', clip: clip.id })
      })
    }
    return start.apply(this, a)
  }
  // Logged here: a source stopped as its context closes never reports "ended".
  AudioBufferSourceNode.prototype.stop = function (...a) {
    if (this.clip && !this.over && !this.cut) log.push({ t: now(), kind: 'cut', clip: this.clip })
    this.cut = true
    return stop.apply(this, a)
  }
  window.__brief = {
    log,
    now,
    attach(session) {
      window.__session = session
      session.player.state.invincible = true
      const radio = session.radioVoice
      const play = radio.play.bind(radio)
      radio.play = request => {
        const result = play(request)
        result.then(outcome => log.push({ t: now(), kind: 'outcome', text: request.text, outcome }))
        return result
      }
    },
  }
}

async function main() {
  // Muted, and kept running if another window covers it.
  const game = await launchGame(['--mute-audio', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion'])
  const { page } = game
  const report = { packageExe: exe, checks: {} }
  try {
    const requests = new Set()
    page.on(message => {
      if (message.method === 'Network.requestWillBeSent') requests.add(message.params.request.url)
    })
    await page.send('Runtime.enable')
    await page.send('Network.enable')
    await page.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    })
    await page.evaluate(`(${watch})(${JSON.stringify(manifest.clips.filter(c =>
      briefClips.includes(c) || c.id === 'awacs.incoming_missile'))})`)

    const click = text => until(`"${text}"`, () => page.evaluate(`(() => {
      const found = [...document.querySelectorAll('button, div, span')]
        .filter(e => e.textContent.trim() === ${JSON.stringify(text)}).at(-1)
      found?.click()
      return !!found
    })()`))
    const read = expression => page.evaluate(expression)
    const onAir = number => until(`line ${number} on the air`,
      () => read(`window.__session.briefing?.onAir?.number === ${number}`), 60000)
    const completed = (text, times) => until(`"${text}" completed ${times} time(s)`, () => read(
      `__brief.log.filter(e => e.kind === 'outcome' && e.outcome === 'completed' && e.text === ${JSON.stringify(text)}).length >= ${times}`), 90000)
    const key = (type, code, keyName, keyCode) => page.send('Input.dispatchKeyEvent', {
      type, code, key: keyName, windowsVirtualKeyCode: keyCode,
    })
    const tap = async (code, keyName, keyCode) => {
      await key('keyDown', code, keyName, keyCode)
      await sleep(120)
      await key('keyUp', code, keyName, keyCode)
    }
    const mark = () => read('__brief.log.length')
    const since = from => read(`__brief.log.slice(${from})`)

    // The player's route: mission select, loadout, launch.
    await click('SINGLE PLAYER')
    await click('Open Field')
    await click('CONTINUE TO BRIEFING')
    await click('CONTINUE TO LOADOUT')
    await click('LAUNCH MISSION')
    await until('the flight session', async () => {
      const { result: proto } = await page.send('Runtime.evaluate', { expression: 'Object.prototype' })
      const { objects } = await page.send('Runtime.queryObjects', { prototypeObjectId: proto.objectId })
      const { result } = await page.send('Runtime.callFunctionOn', {
        objectId: objects.objectId,
        returnByValue: true,
        functionDeclaration: `function () {
          const session = this.find(o => Object.prototype.hasOwnProperty.call(o, 'radioVoice') && o.briefing)
          if (session) window.__brief.attach(session)
          return !!session
        }`,
      })
      await page.send('Runtime.releaseObject', { objectId: objects.objectId })
      return result.value
    })
    report.aircraft = await read('window.__session.player.spec.id')

    // Pass 1: the brief as it arrives, flying and shooting over it.
    await onAir(3)
    const flight = () => read(`(() => {
      const p = window.__session.player
      return { rounds: p.gun.getRoundsRemaining(), pitchRate: p.state.angularRateBody[1],
        line: window.__session.briefing.onAir?.number ?? null }
    })()`)
    const before = await flight()
    await key('keyDown', 'KeyS', 's', 83)
    await key('keyDown', 'Space', ' ', 32)
    await sleep(900)
    const during = await flight()
    await key('keyUp', 'Space', ' ', 32)
    await key('keyUp', 'KeyS', 's', 83)
    report.controlsDuringBrief = { before, during }
    await onAir(6)
    await sleep(500)
    const shot = option('--screenshot')
    if (shot) {
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(shot, Buffer.from(data, 'base64'))
    }
    await completed(LINES[8], 1)
    await sleep(500)
    const first = await since(0)

    // Pass 2: say again; an urgent call over line 3; say again during line 5.
    const secondFrom = await mark()
    await tap('F6', 'F6', 117)
    await onAir(3)
    await sleep(1200)
    await read(`(() => {
      const radio = window.__session.radioVoice
      radio.play(radio.constructor.calls.awacsIncomingMissile())
    })()`)
    await onAir(5)
    await sleep(1000)
    await tap('F6', 'F6', 117)
    await completed(LINES[8], 2)
    await sleep(500)
    const second = await since(secondFrom)
    report.delivered = await read('window.__session.briefing.delivered.map(l => l.number)')

    // Pass 3: abort to debrief with a line on the air.
    const thirdFrom = await mark()
    await tap('F6', 'F6', 117)
    await onAir(1)
    await sleep(300)
    await tap('Escape', 'Escape', 27)
    await click('ABORT TO DEBRIEF')
    await until('the session to be disposed', () => read('window.__session.disposed'))
    const disposedAt = await read('__brief.now()')
    await sleep(5000)
    const third = await since(thirdFrom)
    report.afterDispose = {
      brief: await read('window.__session.briefing.brief'),
      clipsStarted: third.filter(e => e.kind === 'audio' && e.t > disposedAt).length,
      textDrawn: third.filter(e => e.kind === 'drawn' && e.t > disposedAt).length,
    }

    const zero = first[0].t
    const timeline = events => events.map(({ t, ...rest }) => ({ t: (t - zero) / 1000, ...rest }))
    report.pass1 = timeline(first)
    report.pass2 = timeline(second)
    report.pass3 = timeline(third)
    report.clipRequests = [...requests].filter(url => url.includes('/radio/')).map(url => url.split('/radio/')[1])
    report.nonLocalRequests = [...requests].filter(url => !/^(file|data|blob):/.test(url))

    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    const clip = n => briefClips[n - 1].id
    const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    const texts = events => events.filter(e => e.kind === 'drawn').map(e => e.text)
    const briefTexts = events => texts(events).filter(text => LINES.includes(text))
    const clipsOf = (events, kind) => events.filter(e => e.kind === kind).map(e => e.clip)
    const outcomes = events => events.filter(e => e.kind === 'outcome' && (LINES.includes(e.text) || e.text === URGENT))
      .map(e => [e.text, e.outcome])
    const done = n => [LINES[n - 1], 'completed']
    report.checks = {
      'the A-10 is preselected': report.aircraft === 'a10c',
      'pass 1 draws the nine lines in order': same(briefTexts(first), LINES),
      'pass 1 plays each line to the end, in order': same(clipsOf(first, 'ended'), nine.map(clip)) &&
        clipsOf(first, 'cut').length === 0,
      'the gun fired and the jet pitched while a line was on the air': before.line !== null &&
        during.rounds < before.rounds && during.pitchRate > before.pitchRate + 0.05,
      'the urgent call cuts line 3, which restarts; say again cuts line 5': same(outcomes(second), [
        done(1), done(2), [LINES[2], 'interrupted'], [URGENT, 'completed'], done(3), done(4),
        [LINES[4], 'cancelled'], ...nine.map(done),
      ]),
      'only lines 3 and 5 were cut off': same(clipsOf(second, 'cut'), [clip(3), clip(5)]),
      'the urgent call is captioned on screen': texts(second).includes(URGENT_CAPTION),
      'all nine lines stay delivered': same(report.delivered, nine),
      'abort silences the brief and nothing follows': clipsOf(third, 'cut').includes(clip(1)) &&
        report.afterDispose.brief === null && report.afterDispose.clipsStarted === 0 &&
        report.afterDispose.textDrawn === 0,
      'nothing was fetched from outside the package': report.nonLocalRequests.length === 0,
    }
    report.passed = Object.values(report.checks).every(Boolean)
    console.log(JSON.stringify(report, null, 1))
    const out = option('--out')
    if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n')
    if (!report.passed) process.exitCode = 1
  } finally {
    await game.close()
  }
}

main().catch(err => {
  console.error(err.message)
  process.exitCode = 1
})
