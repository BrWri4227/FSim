// Runs inside the packaged renderer (injected by run.cjs). Everything that makes
// sound goes through the packaged AudioManager.createRadioVoice().
window.radioSmoke = (() => {
  let audio, manifest, voice, analyser, log
  const events = []

  const clip = id => manifest.clips.find(c => c.id === id)
  const LABEL = { jtac: 'Axe 21', wingman: 'Two', awacs: 'AWACS', player: 'You' }
  const single = id => {
    const c = clip(id)
    return { speaker: c.speaker, text: `${LABEL[c.speaker]}: ${c.phrase}`, clips: [id] }
  }

  // The combat calls come from the packaged builders (RadioVoice.calls).
  const scenarios = () => {
    const calls = voice.constructor.calls
    const contact = calls.awacsContact({ bearingDeg: 95, rangeNm: 19, angelsKft: 25 })
    const splash = calls.playerSplashOne('You')
    const later = (call, afterMs) => ({ ...call, afterMs })
    return [
      { name: 'Wingman calls', inTurn: true, expect: Array(5).fill('completed'),
        calls: ['Fox 2', 'Guns', 'Splash one', 'Hit, ejecting!', 'Going down!'].map(c => calls.wingman('Two', c)) },
      { name: 'AWACS contact, missile and nose', inTurn: true, expect: Array(3).fill('completed'),
        calls: [contact, calls.awacsIncomingMissile(), single('awacs.bandit_nose')] },
      { name: 'Player splash one', calls: [splash], expect: ['completed'] },
      { name: 'JTAC voice sample', calls: [single('jtac.sample')], expect: ['completed'] },
      { name: 'Three voices back to back', inTurn: true, expect: Array(3).fill('completed'),
        calls: [single('jtac.sample'), calls.wingman('Two', 'Splash one'), contact] },
      { name: 'Urgent call interrupts the JTAC', expect: ['interrupted', 'completed'],
        calls: [single('jtac.sample'), later(calls.awacsIncomingMissile(), 2000)] },
      { name: 'Routine calls wait their turn', expect: ['completed', 'completed'],
        calls: [splash, calls.wingman('Two', 'Fox 2')] },
      { name: 'Newer AWACS picture replaces a waiting one', expect: ['completed', 'superseded', 'completed'],
        calls: [splash, contact, calls.awacsContact({ bearingDeg: 270, rangeNm: 8, angelsKft: 14 })] },
      { name: 'Late call is dropped unheard', expect: ['completed', 'expired'],
        calls: [single('jtac.sample'), { ...contact, maxAgeSec: 2 }] },
      { name: 'Missing audio keeps the text', expect: ['unavailable', 'completed'],
        calls: [{ speaker: 'wingman', text: 'Two: text stays when audio is missing', clips: ['wingman.not_shipped'] }, splash] },
    ]
  }

  const level = () => {
    const samples = new Float32Array(analyser.fftSize)
    analyser.getFloatTimeDomainData(samples)
    return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length)
  }

  const note = line => {
    events.push(line)
    if (!log) return
    log.textContent += line + '\n'
    log.scrollTop = log.scrollHeight
  }

  /** Play one call and measure what reached the radio bus. */
  async function send(call) {
    const t0 = performance.now()
    const seen = { text: call.text, shownMs: null, audioAfterTextMs: null, peakRms: 0 }
    // Measured only from this call's own text onwards, not the call before it.
    const meter = setInterval(() => {
      if (seen.shownMs === null) return
      const rms = level()
      seen.peakRms = Math.max(seen.peakRms, +rms.toFixed(4))
      if (rms > 0.005 && seen.audioAfterTextMs === null) {
        seen.audioAfterTextMs = Math.round(performance.now() - t0) - seen.shownMs
      }
    }, 5)
    const outcome = await voice.play({
      ...call,
      onStart: start => {
        seen.shownMs = Math.round(performance.now() - t0)
        seen.audible = start.audible
      },
    })
    clearInterval(meter)
    note(`  -> ${call.text} : ${outcome}`)
    return { ...seen, outcome, ms: Math.round(performance.now() - t0) }
  }

  async function play(scenario) {
    note(`== ${scenario.name}`)
    const pending = []
    for (const call of scenario.calls) {
      if (call.afterMs) await new Promise(done => setTimeout(done, call.afterMs))
      pending.push(send(call))
      if (scenario.inTurn) await pending[pending.length - 1]
    }
    return Promise.all(pending)
  }

  return {
    async setup(source) {
      manifest = source
      // A second AudioManager from the packaged class, so the muted flight
      // cannot talk over the radio.
      audio = new window.__gameAudio.constructor()
      window.__gameAudio.setMasterVolume(0)
      analyser = audio.ctx.createAnalyser()
      analyser.fftSize = 512
      audio.radioBus.connect(analyser)
      voice = audio.createRadioVoice(start => note(`${start.audible ? '[voice]' : '[text only]'} ${start.text}`))
    },

    async run() {
      const results = []
      for (const scenario of scenarios()) {
        const calls = await play(scenario)
        // Every outcome as expected, sound behind every completed call, and no
        // text for a call that never went on the air.
        const passed = calls.every((c, i) => c.outcome === scenario.expect[i] &&
          (c.outcome !== 'completed' || c.peakRms > 0.01) &&
          ((c.outcome === 'superseded' || c.outcome === 'expired') === (c.shownMs === null)))
        results.push({ name: scenario.name, passed, calls })
      }
      // Every manifest entry, through the bundled allowlist and decoder.
      const catalog = []
      for (const c of manifest.clips) catalog.push({ id: c.id, ...await send(single(c.id)) })
      const failedClips = catalog.filter(c => c.outcome !== 'completed' || c.peakRms <= 0.01).map(c => c.id)
      return {
        passed: results.every(r => r.passed) && failedClips.length === 0,
        catalogPlayed: catalog.length,
        failedClips,
        page: location.href,
        contextState: audio.ctx.state,
        results,
      }
    },

    panel() {
      const panel = document.createElement('div')
      panel.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#07100a;color:#b8f0c4;' +
        'font:13px monospace;padding:16px;display:grid;grid-template-columns:1fr 1fr;gap:16px;overflow:hidden'
      const controls = document.createElement('div')
      controls.style.cssText = 'overflow:auto;display:flex;flex-direction:column;gap:6px;align-items:flex-start'
      log = document.createElement('pre')
      log.style.cssText = 'overflow:auto;margin:0;border:1px solid #2a6a3a;padding:8px;white-space:pre-wrap'
      const heading = text => {
        const h = document.createElement('div')
        h.textContent = text
        h.style.cssText = 'color:#00ff88;margin-top:8px'
        controls.append(h)
      }
      const button = (label, action) => {
        const b = document.createElement('button')
        b.textContent = label
        b.style.cssText = 'font:13px monospace;background:#0a2a0a;color:#b8f0c4;border:1px solid #00ff88;' +
          'padding:4px 10px;cursor:pointer;text-align:left'
        b.onclick = action
        controls.append(b)
      }
      heading('CHECKS')
      scenarios().forEach((scenario, i) => button(`${i + 1}. ${scenario.name}`, () => play(scenario)))
      button('Clear log', () => { log.textContent = '' })
      heading('EVERY CLIP (id, voice, comms text)')
      for (const c of manifest.clips) {
        button(`${c.id}  [${c.voice}]  "${c.phrase}"`, () => send(single(c.id)))
      }
      panel.append(controls, log)
      document.body.append(panel)
    },
  }
})()
