// Moving house: when text covers the pet's desk, it packs the desk into a
// backpack, walks to the clearest spot in its corner, and unpacks there. When
// home (the lower-right) is clear again for a while, it walks back. Pure: the
// Client in scene.tsx steps it once a frame with what lies beneath.

/** A shape under the float, as `surface.beneath` lists it. */
export type Shape = { x: number; y: number; columns: number; rows: number; kind: 'interface' | 'conversation' }

export type Spot = { x: number; y: number }

export type Phase = 'sit' | 'pack' | 'walk' | 'unpack'

export type Roam = {
  phase: Phase
  /** Frames into the phase. */
  phaseT: number
  /** The desk's top-left in the region; fractional while walking. */
  at: Spot
  to: Spot
  /** Frames the desk has been covered, and home has lain clear while away. */
  coveredFor: number
  homeFreeFor: number
  /**
   * How covered each spot has been lately, 0 to 1, row by row: an average
   * over a few seconds, so text and highlight bars streaming past don't move
   * it, while a spot that stays covered does.
   */
  heat: number[]
  /** Frames since it last settled somewhere. */
  settled: number
  /** The room and desk sizes it was laid out for: a resize sends it home. */
  room: string
}

export const PACK_FRAMES = 14
const WALK_X = 0.5
const WALK_Y = 0.25
/** About two seconds of a hot spot before it moves. */
const NOTICE_FRAMES = 18
/** About ten seconds of a clear home before it goes back. */
const HOME_FRAMES = 90
/** About twelve seconds after settling before it moves again. */
const SETTLE_FRAMES = 110
/** Each frame's weight in the average: some three seconds' memory. */
const HEAT_RATE = 0.04
/** Lately covered this much: blocked. Lately under this: clear. */
const BLOCKED = 0.3
const CLEAR = 0.05
const IMPASSABLE = 10_000

export const homeOf = (rw: number, rh: number, pw: number, ph: number): Spot => ({
  x: Math.max(0, rw - pw),
  y: Math.max(0, rh - ph),
})

export const startRoam = (rw: number, rh: number, pw: number, ph: number): Roam => {
  const home = homeOf(rw, rh, pw, ph)
  return {
    phase: 'sit',
    phaseT: 0,
    at: home,
    to: home,
    coveredFor: 0,
    homeFreeFor: 0,
    heat: [],
    settled: SETTLE_FRAMES,
    room: `${rw}x${rh}:${pw}x${ph}`,
  }
}

/** Cells of the rectangle that something lies on; what the float may not paint over counts as a wall. */
export const coverOf = (beneath: readonly Shape[], x: number, y: number, w: number, h: number) => {
  let n = 0
  for (const b of beneath) {
    const ix = Math.max(0, Math.min(x + w, b.x + b.columns) - Math.max(x, b.x))
    const iy = Math.max(0, Math.min(y + h, b.y + b.rows) - Math.max(y, b.y))
    n += ix * iy * (b.kind === 'interface' ? IMPASSABLE : 1)
  }
  return n
}

/** Every spot the desk could stand on, row by row. */
const spotsOf = (rw: number, rh: number, pw: number, ph: number) => {
  const spots: Spot[] = []
  for (let y = 0; y <= Math.max(0, rh - ph); y++) for (let x = 0; x <= Math.max(0, rw - pw); x++) spots.push({ x, y })
  return spots
}

/** How covered a spot is now: 0 to 1, or far past 1 where the float may not paint. */
const coveredNow = (beneath: readonly Shape[], s: Spot, pw: number, ph: number) =>
  coverOf(beneath, s.x, s.y, pw, ph) / Math.max(1, pw * ph)

/** The lately-coolest spot, the nearest to home among equals (rows count double: up and down is farther). */
const coolest = (heat: readonly number[], spots: readonly Spot[], home: Spot) => {
  let best = 0
  let bestScore = Infinity
  spots.forEach((s, i) => {
    const score = (heat[i] ?? 0) * 1000 + Math.abs(home.x - s.x) + Math.abs(home.y - s.y) * 2
    if (score < bestScore) {
      bestScore = score
      best = i
    }
  })
  return best
}

const clampTo = (s: Spot, rw: number, rh: number, pw: number, ph: number): Spot => ({
  x: Math.max(0, Math.min(Math.max(0, rw - pw), s.x)),
  y: Math.max(0, Math.min(Math.max(0, rh - ph), s.y)),
})

const toward = (from: number, to: number, speed: number) =>
  Math.abs(to - from) <= speed ? to : from + Math.sign(to - from) * speed

const packFor = (r: Roam, to: Spot): Roam => ({ ...r, phase: 'pack', phaseT: 0, to, coveredFor: 0, homeFreeFor: 0 })

const indexOf = (spots: readonly Spot[], s: Spot) => spots.findIndex(o => o.x === s.x && o.y === s.y)

/** One frame on. With roaming off, the desk stays at home. */
export const stepRoam = (
  r: Roam,
  beneath: readonly Shape[],
  rw: number,
  rh: number,
  pw: number,
  ph: number,
  isOn: boolean,
): Roam => {
  const home = homeOf(rw, rh, pw, ph)
  // Off, or the room changed size (the first layout, a resize): home, at once.
  if (!isOn || r.room !== `${rw}x${rh}:${pw}x${ph}`) return { ...startRoam(rw, rh, pw, ph), phaseT: r.phaseT + 1 }
  const phaseT = r.phaseT + 1
  // Every spot's recent cover, kept in all phases so it is current on arrival.
  const spots = spotsOf(rw, rh, pw, ph)
  const old = r.heat.length === spots.length ? r.heat : spots.map(() => 0)
  const heat = spots.map((s, i) => {
    const now = coveredNow(beneath, s, pw, ph)
    // Where the float may not paint, at once and for good.
    if (now > 1) return now
    const was = Math.min(1, old[i] ?? 0)
    return was + (now - was) * HEAT_RATE
  })
  const settled = r.settled + 1
  switch (r.phase) {
    case 'pack':
      return phaseT >= PACK_FRAMES ? { ...r, heat, settled, phase: 'walk', phaseT: 0 } : { ...r, heat, settled, phaseT }
    case 'walk': {
      const to = clampTo(r.to, rw, rh, pw, ph)
      const at = { x: toward(r.at.x, to.x, WALK_X), y: toward(r.at.y, to.y, WALK_Y) }
      const isThere = at.x === to.x && at.y === to.y
      return isThere
        ? { ...r, heat, settled, phase: 'unpack', phaseT: 0, at, to }
        : { ...r, heat, settled, phaseT, at, to }
    }
    case 'unpack':
      return phaseT >= PACK_FRAMES
        ? { ...r, heat, phase: 'sit', phaseT: 0, settled: 0 }
        : { ...r, heat, settled, phaseT }
    case 'sit': {
      const at = clampTo({ x: Math.round(r.at.x), y: Math.round(r.at.y) }, rw, rh, pw, ph)
      const here = heat[indexOf(spots, at)] ?? 0
      const homeHeat = heat[indexOf(spots, home)] ?? 0
      const coveredFor = here > BLOCKED ? r.coveredFor + 1 : 0
      const isHome = at.x === home.x && at.y === home.y
      const homeFreeFor = !isHome && homeHeat <= CLEAR / 2 ? r.homeFreeFor + 1 : 0
      const sat = { ...r, heat, settled, phaseT, at, to: at, coveredFor, homeFreeFor }
      // Just moved: stay a while, whatever streams past.
      if (settled < SETTLE_FRAMES) return sat
      if (coveredFor >= NOTICE_FRAMES) {
        const i = coolest(heat, spots, home)
        const best = spots[i] ?? home
        const far = Math.abs(best.x - at.x) + Math.abs(best.y - at.y)
        // Only to a spot lately clear, and a real gain; else look again later.
        if ((heat[i] ?? 0) <= CLEAR && here - (heat[i] ?? 0) >= 0.25 && far >= 1) return packFor(sat, best)
        return { ...sat, coveredFor: 0 }
      }
      if (homeFreeFor >= HOME_FRAMES) return packFor(sat, home)
      return sat
    }
  }
}

/** How far packed the desk is: 0 set out, 1 in the backpack. */
export const packedness = (r: { phase: Phase; phaseT: number }) =>
  r.phase === 'pack'
    ? Math.min(1, r.phaseT / (PACK_FRAMES - 1))
    : r.phase === 'unpack'
      ? Math.max(0, 1 - r.phaseT / (PACK_FRAMES - 1))
      : r.phase === 'walk'
        ? 1
        : 0
