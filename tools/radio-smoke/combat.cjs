#!/usr/bin/env node
// Flies CAP with Wingman in the packaged game and checks the combat radio: the
// wingman, AWACS and player calls are raised through the session's own event
// hooks, and each must show its text with the matching clips behind it. The AI is
// frozen after AWACS has called the bandits, so no stray call upsets the order.
// The game is muted: the sound itself needs a person to listen to it.
//
//   node tools/radio-smoke/combat.cjs
//   --out <file>          also write the evidence JSON
const fs = require('fs')
const path = require('path')
const { exe, sleep, until, launchGame } = require('./game.cjs')

const root = path.resolve(__dirname, '../..')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/renderer/audio/radioManifest.json'), 'utf8'))

/** Runs in the game page before the flight. */
function watch(clips) {
  const drawn = new Set()
  const spoken = []
  const calls = []
  const fillText = CanvasRenderingContext2D.prototype.fillText
  CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
    if (typeof text === 'string' && text.startsWith('CAUTION  ')) drawn.add(text.slice(9))
    return fillText.call(this, text, ...rest)
  }
  const speak = speechSynthesis.speak.bind(speechSynthesis)
  speechSynthesis.speak = u => { spoken.push(u.text); speak(u) }
  window.__combat = {
    drawn, spoken, calls,
    attach(session) {
      window.__session = session
      const radio = session.radioVoice
      const { ctx, radioBus } = session.audioManager
      const analyser = ctx.createAnalyser()
      radioBus.connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      let onAir = null
      setInterval(() => {
        if (!onAir) return
        analyser.getFloatTimeDomainData(samples)
        onAir.peak = Math.max(onAir.peak, ...samples.map(Math.abs))
      }, 10)
      const play = radio.play.bind(radio)
      radio.play = request => {
        const call = { text: request.text, clips: request.clips, shown: false, audible: false, peak: 0, clipsMatch: false, outcome: null }
        calls.push(call)
        const result = play({ ...request, onStart: start => {
          request.onStart?.(start)
          onAir = call
          call.shown = session.radioText === request.text
          call.audible = start.audible
          const played = radio.active.sources.map(s => s.buffer.duration)
          call.clipsMatch = played.length === request.clips.length && request.clips.every((id, i) =>
            Math.abs(clips.find(c => c.id === id).durationSec - played[i]) < 0.003)
        } })
        result.then(outcome => {
          call.outcome = outcome
          if (onAir === call) onAir = null
        })
        return result
      }
    },
  }
}

async function main() {
  const game = await launchGame(['--mute-audio', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion'])
  const { page } = game
  const read = expression => page.evaluate(expression)
  try {
    const requests = new Set()
    page.on(message => {
      if (message.method === 'Network.requestWillBeSent') requests.add(message.params.request.url)
    })
    await page.send('Runtime.enable')
    await page.send('Network.enable')
    await read(`(${watch})(${JSON.stringify(manifest.clips)})`)
    const click = text => until(`"${text}"`, () => read(`(() => {
      const found = [...document.querySelectorAll('button, div, span')]
        .filter(e => e.textContent.trim() === ${JSON.stringify(text)}).at(-1)
      found?.click()
      return !!found
    })()`))
    await click('SINGLE PLAYER')
    await click('CAP with Wingman')
    await click('CONTINUE TO LOADOUT')
    await click('LAUNCH MISSION')
    await until('the flight session', async () => {
      const { result: proto } = await page.send('Runtime.evaluate', { expression: 'Object.prototype' })
      const { objects } = await page.send('Runtime.queryObjects', { prototypeObjectId: proto.objectId })
      const { result } = await page.send('Runtime.callFunctionOn', {
        objectId: objects.objectId,
        returnByValue: true,
        functionDeclaration: `function () {
          const session = this.find(o => Object.prototype.hasOwnProperty.call(o, 'radioVoice') && o.firstFrameDrawn)
          if (session) window.__combat.attach(session)
          return !!session
        }`,
      })
      await page.send('Runtime.releaseObject', { objectId: objects.objectId })
      return result.value
    })

    // AWACS finds the bandits by itself, a couple of seconds into the flight.
    await until('the AWACS contact call', () => read(`[...__combat.drawn].some(t => t.startsWith('AWACS: Bandit, BRA '))`))
    await read(`(() => {
      const s = window.__session
      s.entityManager.update = () => {}
      window.__raise = {
        wingman: (callsign, call) => s.entityManager.onWingmanRadio(callsign, call),
        lost: ejected => s.entityManager.onWingmanLost({ entityId: 'smoke', callsign: 'Two', displayName: 'F-16C', ejected, killerName: null }),
        contact: (bearingDeg, rangeNm, angelsKft) => s.awacs.onBRACallout({ bearingDeg, rangeNm, angelsKft, closingMS: 0 }),
        kill: () => s.combatEvents.emit({ kind: 'DESTROYED', targetId: 'smoke', targetKind: 'AIR',
          targetDisplayName: 'Su-57', friendlyToLocal: false, killerId: 'player', weaponClass: 'MISSILE' }),
        // Through the real tick, which is what notices a new missile.
        missile: id => {
          const p = s.player.state.positionNED
          s.entityManager.getInboundMissiles = () => [{ id, positionNED: [p[0] + 9000, p[1], p[2]], velocityNED: [-600, 0, 0] }]
          setTimeout(() => { s.entityManager.getInboundMissiles = () => [] }, 300)
        },
      }
    })()`)
    const idle = () => read('window.__session.radioVoice.whenIdle()')
    const act = async (raise, waitMs = 0) => {
      await idle()
      const from = await read('__combat.calls.length')
      await read(`(async () => { ${raise} })()`)
      if (waitMs) await sleep(waitMs)
      await idle()
      await sleep(50)
      return read(`__combat.calls.slice(${from})`)
    }
    const pause = ms => `await new Promise(done => setTimeout(done, ${ms}))`

    const report = { packageExe: exe }
    report.inTurn = await act(`__raise.wingman('Two', 'Fox 2'); __raise.wingman('Two', 'Guns'); ` +
      `__raise.wingman('Two', 'Splash one'); __raise.kill()`)
    report.lost = [...await act('__raise.lost(true)'), ...await act('__raise.lost(false)')]
    report.contact = await act('__raise.contact(95, 12, 25)')
    report.interrupt = await act(`__raise.contact(270, 30, 18); ${pause(1000)}; __raise.missile('smoke-1')`, 500)
    report.superseded = await act(`__raise.wingman('Two', 'Splash one'); ${pause(100)}; ` +
      '__raise.contact(10, 40, 20); __raise.contact(20, 35, 20)')
    report.missing = await act(`(() => { const r = __session.radioVoice; r.buffers.clear(); ` +
      `window.__load = r.deps.loadClip; r.deps.loadClip = async () => null })(); __raise.kill()`)
    report.drawn = await read('[...__combat.drawn]')
    report.speechSynthesis = await read('__combat.spoken')

    // End the sortie with one call on the air and another waiting.
    await read('__session.radioVoice.deps.loadClip = window.__load')
    const from = await read('__combat.calls.length')
    await read(`__raise.contact(95, 12, 25); __raise.wingman('Two', 'Guns')`)
    await sleep(500)
    await read('__session.dispose()')
    await sleep(1500)
    report.afterDispose = await read(`__combat.calls.slice(${from})`)
    report.nonLocalRequests = [...requests].filter(url => !/^(file|data|blob):/.test(url))

    const voiced = c => c.outcome === 'completed' && c.shown && c.audible && c.clipsMatch && c.peak > 0.01
    const texts = calls => calls.map(c => c.text.replace(/^.*?: /, ''))
    const outcomes = calls => calls.map(c => c.outcome)
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    report.checks = {
      'routine calls play in turn, each with its own clip and text': report.inTurn.every(voiced) &&
        same(texts(report.inTurn), ['Fox 2', 'Guns', 'Splash one', 'Splash one']),
      'a lost wingman is called': report.lost.every(voiced) && same(texts(report.lost), ['Hit, ejecting!', 'Going down!']),
      'AWACS reads out a contact': report.contact.length === 1 && report.contact.every(voiced),
      'a missile warning cuts off a routine contact': same(outcomes(report.interrupt), ['interrupted', 'completed']) &&
        voiced(report.interrupt[1]),
      'a newer contact replaces a waiting one, which is never shown':
        same(outcomes(report.superseded), ['completed', 'superseded', 'completed']) && !report.superseded[1].shown,
      'missing audio keeps the text': same(outcomes(report.missing), ['unavailable']) && report.missing[0].shown,
      'every call that aired was drawn on the HUD': [report.inTurn, report.lost, report.contact, report.interrupt,
        report.missing].flat().every(c => report.drawn.includes(c.text)),
      'no speech synthesis talks over Splash one': !report.speechSynthesis.some(t => /splash/i.test(t)),
      'ending the sortie silences the radio': same(outcomes(report.afterDispose), ['cancelled', 'cancelled']),
      'nothing was fetched from outside the package': report.nonLocalRequests.length === 0,
    }
    report.passed = Object.values(report.checks).every(Boolean)
    console.log(JSON.stringify(report, null, 1))
    const out = process.argv.indexOf('--out')
    if (out >= 0) fs.writeFileSync(process.argv[out + 1], JSON.stringify(report, null, 2) + '\n')
    if (!report.passed) process.exitCode = 1
  } finally {
    await game.close()
  }
}

main().catch(err => {
  console.error(err.message)
  process.exitCode = 1
})
