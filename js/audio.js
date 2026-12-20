// Reusable Web Audio processor. Processing is lazy so ordinary playback can
// start without waiting for a graph, a device capability query, or a modal.
const bands = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
const channels = ['L', 'R', 'C', 'LFE', 'SL', 'SR']
const names = ['Left', 'Right', 'Centre', 'Subwoofer', 'Surround left', 'Surround right']
const curves = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Speech: [-10, -7, -4, -3, -1, 1, 4, 3, 0, -2],
  Cinema: [3, 4, 2, -1, -2, 0, 2, 2, 1, 0],
  'Bass lift': [4, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Reduce hiss': [0, 0, 0, 0, 0, 0, -1, -3, -7, -10],
}
const routes = [
  'Default',
  'Left to both',
  'Right to both',
  'Mono',
  'Swap L/R',
  '5.1 to stereo',
  'Centre dialogue',
]
const linear = (db) => 10 ** (db / 20)
const dbLabel = (db) => (db > 0 ? '+' : '') + db
const options = (list) => list.map((name) => '<option>' + name + '</option>').join('')

function routing(inputs = 2, outputs = 2) {
  const strips = Array.from({ length: inputs }, (_, i) => {
    const sends = Array.from({ length: outputs }, (_, j) => (i === j ? 0 : null))
    if (outputs === 2 && inputs === 6) {
      if (i === 2) sends.fill(-3)
      if (i >= 4) sends[i - 4] = -3
    }
    return { gain: 0, solo: false, mute: false, sends }
  })
  return { inputs, outputs, strips }
}

function presetRouting(name) {
  const r = routing(['5.1 to stereo', 'Centre dialogue'].includes(name) ? 6 : 2)
  if (name === 'Default' || name === '5.1 to stereo') return r
  for (const [i, strip] of r.strips.entries()) {
    strip.sends.fill(null)
    if (name === 'Left to both' && i === 0) strip.sends.fill(0)
    if (name === 'Right to both' && i === 1) strip.sends.fill(0)
    if (name === 'Centre dialogue' && i === 2) strip.sends.fill(0)
    if (name === 'Mono') strip.sends.fill(-6)
    if (name === 'Swap L/R') strip.sends[1 - i] = 0
  }
  return r
}

// Use the same graph for listening and rendering. Export can pass a second
// element into its own context without changing the running playback session.
function buildGraph(context, source, destination, state, meters) {
  const input = context.createGain()
  input.channelCountMode = 'explicit'
  input.channelCount = state.inputs
  // Speakers mode duplicates mono into L/R and provides standard downmixing
  // when inspecting surround recordings in the default stereo layout.
  input.channelInterpretation = 'speakers'
  const split = context.createChannelSplitter(state.inputs)
  const merge = context.createChannelMerger(state.outputs)
  input.connect(split)
  const lines = state.strips.map((strip, i) => {
    const fader = context.createGain()
    split.connect(fader, i)
    let analyser
    if (meters) {
      analyser = context.createAnalyser()
      analyser.fftSize = 1024
      split.connect(analyser, i)
    }
    const sends = strip.sends.map((_, j) => {
      const amount = context.createGain()
      fader.connect(amount)
      amount.connect(merge, 0, j)
      return amount
    })
    return { fader, analyser, sends }
  })
  const pre = context.createGain()
  merge.connect(pre)
  let tail = pre
  const filters = bands.map((hz, i) => {
    const filter = context.createBiquadFilter()
    filter.type = i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peaking'
    filter.Q.value = 1.4
    filter.frequency.value = Math.min(hz, context.sampleRate * 0.49)
    tail.connect(filter)
    tail = filter
    return filter
  })
  const original = context.createGain()
  const processed = context.createGain()
  tail.connect(processed)
  function apply(initial = false) {
    function set(param, value) {
      if (initial) param.value = value
      else param.setTargetAtTime(value, context.currentTime, 0.007)
    }
    const soloing = state.strips.some((strip) => strip.solo)
    state.strips.forEach((strip, i) => {
      const silent = strip.mute || (soloing && !strip.solo)
      set(lines[i].fader.gain, silent ? 0 : linear(strip.gain))
      strip.sends.forEach((value, j) => {
        set(lines[i].sends[j].gain, value == null ? 0 : linear(value))
      })
    })
    set(pre.gain, linear(state.preamp))
    filters.forEach((filter, i) => set(filter.gain, state.eq[i]))
    set(original.gain, state.bypass ? 1 : 0)
    set(processed.gain, state.bypass ? 0 : 1)
  }
  apply(true)
  source.connect(original)
  source.connect(input)
  original.connect(destination)
  processed.connect(destination)
  function disconnect() {
    source.disconnect(original)
    source.disconnect(input)
    original.disconnect()
    processed.disconnect()
  }
  return { apply, disconnect, lines, filters }
}

function renderDial(hz, index) {
  const label = hz < 1000 ? hz : hz / 1000 + 'k'
  return `<label class="mx-dial"><output></output>
    <input type="range" min="-12" max="12" step="1" data-band="${index}" aria-label="${hz} Hz gain in dB">
    <span>${label}</span></label>`
}

function renderStrip(strip, i) {
  return `<div class="mx-strip" data-strip="${i}">
    <strong title="${names[i]}">${channels[i]}</strong>
    <div class="mx-scale"><input type="range" min="-36" max="12" step="1" value="${strip.gain}" aria-label="${names[i]} gain in dB">
    <div class="mx-meter"><span></span></div></div>
    <output>${dbLabel(strip.gain)} dB</output>
    <button type="button" data-toggle="mute" aria-pressed="${strip.mute}" aria-label="Mute ${names[i]}">M</button>
    <button type="button" data-toggle="solo" aria-pressed="${strip.solo}" aria-label="Solo ${names[i]}">S</button>
    </div>`
}

function renderMatrix({ inputs, outputs, strips }) {
  const heading = channels
    .slice(0, outputs)
    .map((c) => '<strong>' + c + '</strong>')
    .join('')
  const cells = strips
    .slice(0, inputs)
    .map(({ sends }, i) => {
      const row = sends
        .map((db, j) => {
          const label = names[i] + ' input to ' + names[j] + ' output'
          const level = db == null ? 'off' : db + ' dB'
          return `<button type="button" data-in="${i}" data-out="${j}" title="${label}" aria-label="${label}, ${level}" aria-pressed="${db != null}">${db ?? '–'}</button>`
        })
        .join('')
      return '<strong>' + channels[i] + '</strong>' + row
    })
    .join('')
  return `<div class="mx-matrix" style="--columns:${outputs}"><span>In / Out</span>${heading}${cells}</div>`
}

function dialogMarkup() {
  return `<div class="mx-head">
    <h2>Audio mixer</h2>
    <button type="button" class="mx-bypass" aria-pressed="false">Bypass</button>
    <button type="button" class="mx-x" aria-label="Close audio mixer">×</button>
  </div>
  <div class="mx-tabs">
    <button type="button" aria-pressed="true">Equalizer</button>
    <button type="button" aria-pressed="false">Channel mixer</button>
  </div>
  <div class="mx-message" role="status" hidden></div>
  <div class="mx-content">
    <section class="mx-eq">
      <div class="mx-row">
        <label>Preset <select class="mx-curve">${options(Object.keys(curves))}<option disabled>Custom</option></select></label>
        <button type="button" class="mx-clear">Reset EQ</button>
      </div>
      <canvas class="mx-response" aria-label="Equalizer response"></canvas>
      <div class="mx-dials">${bands.map(renderDial).join('')}</div>
      <label class="mx-pre">Preamp <input type="range" min="-24" max="6" step="1"><output></output></label>
    </section>
    <section class="mx-channels" hidden>
      <div class="mx-row">
        <label>Routing <select class="mx-route">${options(routes)}<option disabled>Custom</option></select></label>
        <button type="button" class="mx-default">Reset mix</button>
      </div>
      <div class="mx-row mx-layout">
        <label>Input <select class="mx-input"><option value="2">Stereo</option><option value="6">5.1</option></select></label>
        <label>Output <select class="mx-output"><option value="2">Stereo</option><option value="6">5.1</option></select></label>
      </div>
      <div class="mx-cap"></div>
      <div class="mx-strips"></div>
      <div class="mx-routing"></div>
      <p>Tap a route to cycle through 0, −3, −6 dB and off.</p>
      <label class="mx-pin"><input type="checkbox"> Keep routing between files</label>
    </section>
  </div>`
}

export function createAudio(video) {
  const key = 'Queuevid:' + new URL('.', location.href).pathname + ':audio-v1'
  const state = { ...routing(), preamp: 0, eq: [...curves.Flat], bypass: false, pin: false }
  let context, input, bus, capture, graph, dialog, meterFrame, responseTimer
  const sources = new WeakMap()
  let routeName = 'Default'
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (
      saved &&
      saved.eq?.length === bands.length &&
      saved.eq.every((x) => Number.isInteger(x) && Math.abs(x) <= 12) &&
      Number.isInteger(saved.preamp) &&
      saved.preamp >= -24 &&
      saved.preamp <= 6
    ) {
      state.eq = saved.eq
      state.preamp = saved.preamp
      state.bypass = Boolean(saved.bypass)
    }
  } catch {
    /* Session-only when browser storage is disabled. */
  }

  const find = (selector) => dialog.querySelector(selector)
  const all = (selector) => [...dialog.querySelectorAll(selector)]
  function announce(message) {
    if (!dialog) return
    find('.mx-message').textContent = message
    find('.mx-message').hidden = !message
  }

  function reroute() {
    // Keep the original output connected until the new graph is ready.
    const old = graph
    const next = buildGraph(context, input, bus, state, true)
    old?.disconnect()
    graph = next
  }

  function attach(element) {
    if (sources.has(element)) return
    const node = context.createMediaElementSource(element)
    node.connect(input)
    sources.set(element, node)
  }

  function start() {
    if (graph) return
    const Audio = window.AudioContext || window.webkitAudioContext
    if (!Audio) throw Error('This browser does not support Web Audio.')
    context ??= new Audio({ latencyHint: 'interactive' })
    if (input) input.disconnect()
    else input = context.createGain()
    attach(video)
    bus ??= context.createGain()
    if (context.state !== 'running') context.resume().catch(() => announce('Tap play to activate audio.'))
    try {
      reroute()
    } catch (error) {
      // A media element can be claimed only once. Keep a dry fallback path.
      input.disconnect()
      input.connect(context.destination)
      throw error
    }
    bus.connect(context.destination)
  }

  async function activate(element = video) {
    try {
      if (!state.bypass && (state.preamp || state.eq.some(Boolean))) start()
      // The same EQ, channel routing and mute state apply on the lock screen.
      // Without a mixer, both players retain native audio output.
      if (context && input && element instanceof HTMLMediaElement) attach(element)
      if (context && context.state !== 'running') await context.resume()
    } catch (error) {
      announce(error.message)
    }
  }

  function save() {
    const { preamp, eq, bypass } = state
    try {
      localStorage.setItem(key, JSON.stringify({ preamp, eq, bypass }))
    } catch {}
  }

  function response() {
    const canvas = find('canvas')
    const width = canvas.clientWidth
    if (!width || !graph) return
    const height = canvas.clientHeight
    const scale = devicePixelRatio || 1
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext('2d')
    ctx.scale(scale, scale)
    const count = 300
    const hz = Float32Array.from(
      { length: count },
      (_, i) => 31 * (Math.min(16000, context.sampleRate * 0.49) / 31) ** (i / (count - 1)),
    )
    const response = new Float32Array(count).fill(state.preamp)
    const mag = new Float32Array(count)
    const phase = new Float32Array(count)
    for (const filter of graph.filters) {
      filter.getFrequencyResponse(hz, mag, phase)
      for (let i = 0; i < count; i++) response[i] += 20 * Math.log10(mag[i])
    }
    ctx.fillStyle = '#ffffff30'
    ctx.fillRect(0, height / 2, width, 1)
    ctx.strokeStyle = '#ff745e'
    ctx.lineWidth = 2
    ctx.beginPath()
    response.forEach((db, i) => ctx.lineTo((i / (count - 1)) * width, height / 2 - (db * height) / 36))
    ctx.stroke()
    ctx.lineTo(width, height)
    ctx.lineTo(0, height)
    ctx.fillStyle = '#ff60461a'
    ctx.fill()
  }

  function updateEQ() {
    const preset = Object.keys(curves).find((name) => curves[name].every((v, i) => v === state.eq[i]))
    find('.mx-curve').value = preset || 'Custom'
    all('[data-band]').forEach((slider, i) => {
      slider.value = state.eq[i]
      slider.parentElement.querySelector('output').value = dbLabel(state.eq[i])
    })
    find('.mx-pre input').value = state.preamp
    find('.mx-pre output').value = dbLabel(state.preamp) + ' dB'
    graph?.apply()
    clearTimeout(responseTimer)
    responseTimer = setTimeout(response, 45)
    save()
  }

  function meters() {
    cancelAnimationFrame(meterFrame)
    const bars = all('.mx-meter span')
    const samples = new Float32Array(1024)
    function draw() {
      if (!dialog.open || find('.mx-channels').hidden || !graph) return
      graph.lines.forEach(({ analyser }, i) => {
        analyser.getFloatTimeDomainData(samples)
        let peak = 0
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
        const fraction = Math.max(0, Math.min(1, 1 + Math.log10(peak) / 3))
        bars[i].style.transform = 'scaleX(' + fraction + ')'
      })
      meterFrame = requestAnimationFrame(draw)
    }
    draw()
  }

  function displayRouting() {
    find('.mx-strips').innerHTML = state.strips.map(renderStrip).join('')
    find('.mx-routing').innerHTML = renderMatrix(state)
    find('.mx-route').value = routeName
    find('.mx-input').value = state.inputs
    find('.mx-output').value = state.outputs
    const max = context?.destination.maxChannelCount || 2
    find('.mx-output option[value="6"]').disabled = max < 6
    find('.mx-cap').textContent =
      'Device output up to ' + max + ' channels. 5.1 input requires a multichannel decoder.'
    meters()
  }

  function changeRouting(newRouting, name = 'Custom') {
    try {
      if (newRouting.outputs !== state.outputs) context.destination.channelCount = newRouting.outputs
    } catch {
      announce('This device cannot switch to that output layout.')
      displayRouting()
      return
    }
    Object.assign(state, newRouting)
    routeName = name
    if (graph) reroute()
    if (dialog) displayRouting()
  }

  function buildDialog() {
    dialog = document.createElement('dialog')
    dialog.className = 'qv-mixer'
    dialog.setAttribute('aria-label', 'Audio mixer')
    dialog.innerHTML = dialogMarkup()
    document.body.append(dialog)
    find('.mx-x').onclick = () => dialog.close()
    dialog.onclose = () => cancelAnimationFrame(meterFrame)
    dialog.onkeydown = (event) => event.stopPropagation()
    find('.mx-bypass').onclick = (event) => {
      state.bypass = !state.bypass
      event.currentTarget.setAttribute('aria-pressed', state.bypass)
      graph?.apply()
      save()
    }
    const tabs = all('.mx-tabs button')
    tabs.forEach((tab, i) => {
      tab.onclick = () => {
        tabs.forEach((b) => b.setAttribute('aria-pressed', b === tab))
        find('.mx-eq').hidden = i !== 0
        find('.mx-channels').hidden = i !== 1
        if (i) displayRouting()
        else response()
      }
    })
    find('.mx-curve').onchange = (event) => {
      state.eq = [...curves[event.target.value]]
      state.preamp = -Math.max(...state.eq)
      updateEQ()
    }
    find('.mx-clear').onclick = () => {
      state.eq = [...curves.Flat]
      state.preamp = 0
      updateEQ()
    }
    find('.mx-eq').oninput = (event) => {
      if (event.target.type !== 'range') return
      const index = event.target.dataset.band
      if (index == null) state.preamp = +event.target.value
      else state.eq[index] = +event.target.value
      updateEQ()
    }
    dialog.ondblclick = (event) => {
      if (event.target.type !== 'range') return
      event.target.value = 0
      event.target.dispatchEvent(new Event('input', { bubbles: true }))
    }
    find('.mx-default').onclick = () => changeRouting(routing(), 'Default')
    find('.mx-route').onchange = (event) =>
      changeRouting(presetRouting(event.target.value), event.target.value)
    find('.mx-input').onchange = (event) => changeRouting(routing(+event.target.value, state.outputs))
    find('.mx-output').onchange = (event) => {
      const outputs = +event.target.value
      changeRouting(routing(outputs === 6 ? 6 : state.inputs, outputs))
    }
    find('.mx-pin input').onchange = (event) => {
      state.pin = event.target.checked
    }
    find('.mx-strips').oninput = (event) => {
      const row = event.target.closest('.mx-strip')
      const strip = state.strips[row.dataset.strip]
      strip.gain = +event.target.value
      row.querySelector('output').value = dbLabel(strip.gain) + ' dB'
      graph?.apply()
    }
    find('.mx-channels').onclick = (event) => {
      const button = event.target.closest('button[data-toggle], button[data-in]')
      if (!button) return
      const control = button.dataset.toggle
      if (control) {
        const strip = state.strips[button.closest('.mx-strip').dataset.strip]
        strip[control] = !strip[control]
        button.setAttribute('aria-pressed', strip[control])
      } else {
        const sends = state.strips[button.dataset.in].sends
        const j = button.dataset.out
        const values = [null, 0, -3, -6]
        sends[j] = values[(values.indexOf(sends[j]) + 1) % values.length]
        button.textContent = sends[j] ?? '–'
        const level = sends[j] == null ? 'off' : sends[j] + ' dB'
        button.setAttribute('aria-label', button.title + ', ' + level)
        button.setAttribute('aria-pressed', sends[j] != null)
        routeName = 'Custom'
        find('.mx-route').value = routeName
      }
      graph?.apply()
    }
  }

  function open() {
    if (!dialog) buildDialog()
    if (!dialog.open) dialog.showModal()
    try {
      start()
      find('.mx-content').hidden = false
      find('.mx-tabs').hidden = false
      activate()
      announce('')
      find('.mx-bypass').setAttribute('aria-pressed', state.bypass)
      updateEQ()
      displayRouting()
    } catch (error) {
      find('.mx-content').hidden = true
      find('.mx-tabs').hidden = true
      announce(error.message)
    }
  }

  return {
    activate,
    open,
    softwareInput() { start(); return { context, input } },
    resetSource() {
      if (!state.pin && graph) changeRouting(routing(), 'Default')
    },
    stream() {
      start()
      if (!capture) {
        capture = context.createMediaStreamDestination()
        bus.connect(capture)
      }
      return capture.stream
    },
    connectExport(exportContext, source, destination) {
      return buildGraph(exportContext, source, destination, state, false).disconnect
    },
  }
}
