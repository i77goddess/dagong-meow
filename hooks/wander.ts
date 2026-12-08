// Roaming the whole screen: in the underlay the pet cannot see the text, so
// it keeps to where text seldom is. It goes out only while Claude is idle,
// up and down the right edge, where lines of text seldom reach: it sits a
// while, packs the desk into its backpack, walks there and unpacks. Once a
// turn starts it heads home, above the prompt, and stays until it ends.
// Pure: sky.tsx steps it.

import { PACK_FRAMES, type Phase, type Spot } from './roam'

export type Wander = {
  phase: Phase
  phaseT: number
  at: Spot
  to: Spot
  /** Frames to sit before moving on. */
  restFor: number
  /** The screen and desk sizes it was laid out for: a resize starts it over. */
  room: string
}

/**
 * Rows kept clear at the bottom by default: the prompt and what stacks on it,
 * so that at home the desk stands just above the corner's row of meters
 * (the screenBottom setting changes it).
 */
export const PROMPT_ROWS = 8
const WALK_X = 0.5
const WALK_Y = 0.4
const FIRST_REST = 150
/** After a turn ends, about ten seconds at home before it goes out again. */
const AFTER_WORK = 90
/** How far in from the right edge a spot may be: a column or two of play. */
const EDGE_PLAY = 2

const roomOf = (cols: number, rows: number, pw: number, ph: number, bottom: number) => `${cols}x${rows}:${pw}x${ph}:${bottom}`

/** The lowest, rightmost spot: just above the prompt, by the right edge. */
export const wanderHome = (cols: number, rows: number, pw: number, ph: number, bottom = PROMPT_ROWS): Spot => ({
  x: Math.max(0, cols - pw - 2),
  y: Math.max(0, rows - ph - bottom),
})

export const startWander = (cols: number, rows: number, pw: number, ph: number, bottom = PROMPT_ROWS): Wander => {
  const home = wanderHome(cols, rows, pw, ph, bottom)
  return { phase: 'sit', phaseT: 0, at: home, to: home, restFor: FIRST_REST, room: roomOf(cols, rows, pw, ph, bottom) }
}

/** Somewhere new: up or down the right edge. */
export const pickSpot = (
  cols: number,
  rows: number,
  pw: number,
  ph: number,
  from: Spot,
  rnd: () => number,
  bottom = PROMPT_ROWS,
): Spot => {
  const home = wanderHome(cols, rows, pw, ph, bottom)
  const span = Math.min(EDGE_PLAY, home.x)
  for (let i = 0; i < 6; i++) {
    const spot = { x: home.x - Math.floor(rnd() * (span + 1)), y: Math.floor(rnd() * (home.y + 1)) }
    if (Math.abs(spot.y - from.y) >= 4) return spot
  }
  return home
}

const toward = (from: number, to: number, speed: number) =>
  Math.abs(to - from) <= speed ? to : from + Math.sign(to - from) * speed

const isAt = (a: Spot, b: Spot) => a.x === b.x && a.y === b.y

/** One frame on; `isWorking` while a turn runs: home, and stay there. */
export const stepWander = (
  w: Wander,
  cols: number,
  rows: number,
  pw: number,
  ph: number,
  rnd: () => number,
  isWorking = false,
  bottom = PROMPT_ROWS,
): Wander => {
  if (w.room !== roomOf(cols, rows, pw, ph, bottom)) return startWander(cols, rows, pw, ph, bottom)
  const home = wanderHome(cols, rows, pw, ph, bottom)
  if (isWorking) {
    // At home: sit, and wait a little after the turn before going out again.
    if (w.phase === 'sit' && isAt(w.at, home)) return { ...w, phaseT: 0, restFor: AFTER_WORK }
    // Out: pack up and come back; on the way, turn round.
    if (w.phase === 'sit') return { ...w, phase: 'pack', phaseT: 0, to: home }
    if (!isAt(w.to, home)) w = { ...w, to: home }
  }
  const phaseT = w.phaseT + 1
  switch (w.phase) {
    case 'sit':
      return phaseT >= w.restFor
        ? { ...w, phase: 'pack', phaseT: 0, to: pickSpot(cols, rows, pw, ph, w.at, rnd, bottom) }
        : { ...w, phaseT }
    case 'pack':
      return phaseT >= PACK_FRAMES ? { ...w, phase: 'walk', phaseT: 0 } : { ...w, phaseT }
    case 'walk': {
      const at = { x: toward(w.at.x, w.to.x, WALK_X), y: toward(w.at.y, w.to.y, WALK_Y) }
      return at.x === w.to.x && at.y === w.to.y ? { ...w, phase: 'unpack', phaseT: 0, at } : { ...w, phaseT, at }
    }
    case 'unpack':
      // Settled: stay some 20 to 55 seconds.
      return phaseT >= PACK_FRAMES ? { ...w, phase: 'sit', phaseT: 0, restFor: 180 + Math.floor(rnd() * 320) } : { ...w, phaseT }
  }
}
