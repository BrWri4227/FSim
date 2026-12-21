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

  const scenarios = () => [
    { name: 'Player splash one', calls: [single('player.splash_one')], expect: ['completed'] },
  ]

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
    const seen = { text: call.text, shownMs: null, heardMs: null, peakRms: 0 }
    const meter = setInterval(() => {
      const rms = level()
      seen.peakRms = Math.max(seen.peakRms, +rms.toFixed(4))
      if (rms > 0.005 && seen.heardMs === null) seen.heardMs = Math.round(performance.now() - t0)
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
        const passed = calls.every((c, i) => c.outcome === scenario.expect[i] &&
          (c.outcome !== 'completed' || c.peakRms > 0.01))
        results.push({ name: scenario.name, passed, calls })
      }
      return {
        passed: results.every(r => r.passed),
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
      heading('EVERY CLIP (id, voice, comms text)')
      for (const c of manifest.clips) {
        button(`${c.id}  [${c.voice}]  "${c.phrase}"`, () => send(single(c.id)))
      }
      panel.append(controls, log)
      document.body.append(panel)
    },
  }
})()
