// Each player owns its timers and its skip ladder.
const steps = [5, 10, 15, 30, 60]
const holdDelay = 320

export function tapSequence({ settings, toggle, jump, clear, clock = globalThis }) {
  let single, hold, expire, pendingSide, press
  let direction = 0, next = 0

  function reset() {
    for (const timer of [single, hold, expire]) clock.clearTimeout(timer)
    pendingSide = press = null
    direction = next = 0
    clear()
  }

  function armExpiry() {
    clock.clearTimeout(expire)
    expire = clock.setTimeout(() => { direction = next = 0; clear() }, settings().chain)
  }

  function apply(p) {
    direction = p.side
    next = Math.min(p.index + 1, steps.length - 1)
    jump(direction * steps[p.index], direction * steps[next])
  }

  function down(side) {
    const paired = pendingSide === side
    clock.clearTimeout(single)
    pendingSide = null
    press = { side, paired, index: side === direction ? next : 0, held: false }
    if (!paired) return
    clock.clearTimeout(expire)
    const p = press
    function repeat() {
      if (press !== p) return
      p.held = true
      apply(p)
      if (press === p) hold = clock.setTimeout(repeat, settings().interval)
    }
    hold = clock.setTimeout(repeat, holdDelay)
  }

  function up() {
    const p = press
    if (!p) return
    clock.clearTimeout(hold)
    if (p.paired) {
      if (!p.held) apply(p)
      if (press === p) armExpiry()
    } else {
      pendingSide = p.side
      single = clock.setTimeout(() => { reset(); toggle() }, settings().delay)
    }
    press = null
  }
  return { down, up, reset }
}
