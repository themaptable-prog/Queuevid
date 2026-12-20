import { analyze, readAnalysis } from './analysis.js'
import { samples } from './samples.js'

export function sampleItems() {
  return samples.map((sample, i) => ({
    id: 'sample-' + i,
    name: sample.title + '.webm',
    title: sample.title,
    folder: 'Queuevid samples',
    demo: i,
    modified: 0,
    created: 0,
    opened: 0,
    position: i === 0 ? 16 : 0,
    notes: [],
    ranges: [],
    status: 'Unreviewed',
  }))
}

export function setupSample(item) {
  const sample = samples[item.demo]
  item.poster = './assets/' + item.demo + '.jpg'
  item.duration = sample.duration
  item.frameDuration = 1 / 24
  item.cuts = sample.cuts
  item.peaks = sample.peaks
  item.film = sample.frames.map((img, i) => ({
    url: './assets/' + img + '.jpg',
    time: i ? item.cuts[i - 1] : 0,
  }))
  item.thumbs = []
  for (let time = 0; time < item.duration; time += 15) {
    item.thumbs.push({ time, url: item.film.findLast((frame) => frame.time <= time).url })
  }
}

export async function sampleFile(item) {
  if (item.file) return item.file
  const response = await fetch('./assets/sample-' + item.demo + '.webm')
  if (!response.ok) throw Error('The sample is unavailable. Open a local file to continue.')
  item.file = new File([await response.blob()], item.name, { type: 'video/webm', lastModified: 0 })
  item.size = item.file.size
  return item.file
}

// Indexing is deliberately serial. User interaction and a newly opened file
// can pre-empt work on a background library item at any point.
export function indexer(update) {
  const pending = []
  let running, delay
  function schedule(item, mode = 'thumbs', priority = false) {
    if (!item || item.demo != null || item[mode + 'Done']) return
    if (running?.item === item && running.mode === mode) return
    const i = pending.findIndex((t) => t.item === item && t.mode === mode)
    if (i >= 0) {
      if (!priority) return
      pending.splice(i, 1)
    }
    if (priority) pending.unshift({ item, mode })
    else pending.push({ item, mode })
    if (!running && !delay) delay = setTimeout(next, 60)
  }
  function cancel() {
    clearTimeout(delay)
    delay = null
    if (running) running.controller.abort()
  }
  function active(item) {
    if (running && running.item !== item) cancel()
    if (item.file && item.thumbs?.length === 0 && item.peaks?.length) item.detailDone = true
    schedule(item, 'detail', true)
    schedule(item, 'thumbs', true)
    if (!running && !delay) delay = setTimeout(next, 200)
  }
  async function next() {
    delay = null
    if (running || !pending.length) return
    const task = pending.shift()
    const { mode, item } = task
    const controller = new AbortController()
    running = { ...task, controller }
    function accept(patch) {
      if (!patch || controller.signal.aborted) return
      Object.assign(item, patch)
      update(item, mode)
    }
    try {
      if (item.file || (item.linkedPath && mode === 'thumbs')) await analyze(item, { mode, signal: controller.signal, onUpdate: accept })
      else accept(await readAnalysis(item, mode))
      item[mode + 'Done'] = true
    } catch (error) {
      if (controller.signal.aborted) pending.push(task)
      else item[mode + 'Done'] = true
    } finally {
      running = null
      if (pending.length) delay = setTimeout(next, 80)
    }
  }
  return { schedule, active, cancel }
}
