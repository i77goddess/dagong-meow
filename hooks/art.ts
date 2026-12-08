// The desk scene as pure functions: no `$`, no surface. The `Client` module
// (scene.tsx) animates it on the drawing thread; the hooks module draws one
// still frame of it where a surface has no `Client` (VS Code, mobile).
//
// Monochrome on purpose: every cell is blank, ink, dim ink or bold ink.

import type { Mood, WeatherKind } from '../types'

export type SceneProps = {
  mode: 'full' | 'mini'
  mood: Mood
  weather: WeatherKind
  isHeavy: boolean
  isNight: boolean
  /** Left stack: the context window's fill, 0 to 1. */
  left: number
  /** Right stack: conversation turns, 0 to 1. */
  right: number
  /** The region's size, for the first call before layout has measured it. */
  cols: number
  rows: number
}

/**
 * 0 blank, 1 ink, 2 dim, 3 bold, 4 an opaque blank (a face's inside),
 * 5 a blank over the transcript (the sky passes behind it).
 */
export type Canvas = { w: number; h: number; ch: string[]; st: number[] }

export type Run = { text: string; style: 'ink' | 'dim' | 'bold' }

const OPAQUE = '$'

export const canvas = (w: number, h: number): Canvas => ({
  w,
  h,
  ch: new Array<string>(w * h).fill(' '),
  st: new Array<number>(w * h).fill(0),
})

const inside = (c: Canvas, x: number, y: number) =>
  x >= 0 && x < c.w && y >= 0 && y < c.h

export const isFree = (c: Canvas, x: number, y: number) =>
  inside(c, x, y) && c.st[y * c.w + x] === 0

/** Marks the cells over the transcript, so the sky leaves its text alone. */
export const mask = (c: Canvas, rects: readonly { x: number; y: number; columns: number; rows: number }[]) => {
  for (const r of rects) {
    for (let y = Math.max(0, r.y); y < Math.min(c.h, r.y + r.rows); y++) {
      for (let x = Math.max(0, r.x); x < Math.min(c.w, r.x + r.columns); x++) {
        if (c.st[y * c.w + x] === 0) c.st[y * c.w + x] = 5
      }
    }
  }
}

/** Writes `s` at x, y; a space is see-through, `$` an opaque blank. */
export const put = (c: Canvas, x: number, y: number, s: string, style = 1, onlyFree = false) => {
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    const xx = x + i
    if (ch === ' ' || !inside(c, xx, y)) continue
    const k = y * c.w + xx
    if (onlyFree && c.st[k] !== 0) continue
    c.ch[k] = ch === OPAQUE ? ' ' : (ch ?? ' ')
    c.st[k] = ch === OPAQUE ? 4 : style
  }
}

export const erase = (c: Canvas, x: number, y: number) => {
  if (!inside(c, x, y)) return
  c.ch[y * c.w + x] = ' '
  c.st[y * c.w + x] = 0
}

/** xs[i], wrapping around both ends. */
export const cyc = <T,>(xs: readonly T[], i: number): T => xs[((i % xs.length) + xs.length) % xs.length] as T

export const hash = (n: number) => Math.imul(n ^ 0x9e3779b9, 2654435761) >>> 0

/** A small seeded generator, for still frames that must not flicker. */
export const seeded = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let r = Math.imul(a ^ (a >>> 15), 1 | a)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------- the worker

// 15 columns wide; its last row sits on the desk. Eyes at (6,2) and (8,2),
// mouth at (7,3), the laptop's lid faces the worker, its back faces us.
const BODY = [
  '     .---.     ',
  '    /$$$$$\\    ',
  '    |$$$$$|    ',
  '    \\$$$$$/    ',
  "     '-.-'     ",
  "   .-'$$$'-.   ",
  '  /$┌─────┐$\\  ',
  '  |$│$$*$$│$|  ',
  '  m_│_____│_m  ',
]
export const BODY_W = 15
export const BODY_H = BODY.length

const GLYPHS = '{}();<>/=+01*#'

type Hand = 'down' | 'up' | 'gone'

const drawPerson = (c: Canvas, px: number, py: number, mood: Mood, t: number) => {
  BODY.forEach((row, i) => put(c, px, py + i, row))
  const at = (x: number, y: number, ch: string, style = 1) => put(c, px + x, py + y, ch, style)
  const off = (x: number, y: number) => erase(c, px + x, py + y)
  const free = (x: number, y: number, ch: string, style = 1) =>
    put(c, px + x, py + y, ch, style, true)

  const hand = (side: 'L' | 'R', how: Hand) => {
    const [arm, edge, pad] = side === 'L' ? [2, 3, 3] : [12, 11, 11]
    if (how === 'down') return
    if (how === 'up') {
      at(arm, 7, 'm')
      off(arm, 8)
      off(pad, 8)
      return
    }
    off(arm, 6)
    off(arm, 7)
    off(arm, 8)
    off(edge, 6)
    off(edge, 7)
    off(pad, 8)
  }

  let eyes: [string, string] = ['o', 'o']
  let shift = 0
  let mouth = '-'
  const isBlink = t % 47 < 2

  switch (mood) {
    case 'code': {
      // Furious typing: the hands swap every frame, code flies off the keys.
      mouth = '='
      const phase = t % 2
      hand('L', phase ? 'up' : 'down')
      hand('R', phase ? 'down' : 'up')
      for (let k = 0; k < 4; k++) {
        const life = 8
        const ph = (t + k * 2) % life
        const gen = Math.floor((t + k * 2) / life)
        const isRight = (k + gen) % 2 === 1
        const x = isRight ? 12 + ((gen * 3 + k) % 3) : (gen * 5 + k) % 3
        const y = 6 - Math.floor(ph / 2)
        free(x, y, cyc([...GLYPHS], gen * 7 + k * 3), 2)
      }
      free(-1, 7, t % 2 ? '-' : '=', 2)
      free(BODY_W, 7, t % 2 ? '=' : '-', 2)
      break
    }
    case 'think': {
      // Typing at a steady pace, a thought bubble filling with dots.
      mouth = '~'
      shift = 1
      const phase = Math.floor(t / 3) % 2
      hand('L', phase ? 'up' : 'down')
      hand('R', phase ? 'down' : 'up')
      const dots = Math.floor(t / 5) % 4
      at(11, -1, 'o', 2)
      at(12, -2, 'O', 2)
      at(13, -3, `(${'. . .'.slice(0, dots * 2).padEnd(5, '$')})`)
      break
    }
    case 'read': {
      // Eyes run along the lines; now and then a few keys.
      shift = cyc([-1, 0, 1, 0], Math.floor(t / 6))
      const isTyping = t % 30 < 6
      const phase = Math.floor(t / 2) % 2
      hand('L', isTyping && phase ? 'up' : 'down')
      hand('R', isTyping && !phase ? 'up' : 'down')
      break
    }
    case 'error': {
      // Sweat, a hand scratching the head, a "?!" above.
      eyes = ['>', '<']
      mouth = '~'
      hand('R', 'gone')
      for (let y = 2; y <= 4; y++) at(11, y, '|')
      at(11, 5, '|')
      if (Math.floor(t / 3) % 2) {
        at(10, 0, 'm')
        at(11, 1, '/')
      } else {
        at(11, 1, 'm')
      }
      const drop = Math.floor(t / 2) % 5
      free(3, 1 + drop, drop < 3 ? "'" : ',', 1)
      free(2, 1 + ((drop + 2) % 5), "'", 2)
      if (t % 8 < 6) at(6, -1, Math.floor(t / 8) % 2 ? '!?' : '?!', 3)
      break
    }
    case 'ask': {
      // Hand up, waving; a question waits above.
      mouth = 'o'
      hand('R', 'gone')
      for (let y = 2; y <= 4; y++) at(11, y, '|')
      at(11, 5, '|')
      if (Math.floor(t / 4) % 2) {
        at(12, 1, '/')
        at(13, 0, 'm')
      } else {
        at(11, 1, '|')
        at(11, 0, 'm')
      }
      if (t % 12 < 9) at(5, -2, '( ? )', 3)
      break
    }
    case 'done': {
      // Both arms up.
      eyes = ['^', '^']
      mouth = 'v'
      hand('L', 'gone')
      hand('R', 'gone')
      at(2, 4, '\\')
      at(1, 3, '\\')
      at(12, 4, '/')
      at(13, 3, '/')
      const sparkle = Math.floor(t / 3) % 2 ? '*' : '+'
      free(0, 1, sparkle, 3)
      free(14, 1, sparkle === '*' ? '+' : '*', 3)
      free(2, -1, '.', 2)
      free(12, -1, '.', 2)
      break
    }
    case 'sleep': {
      eyes = ['-', '-']
      mouth = 'o'
      const shown = Math.floor(t / 6) % 4
      const zs: [number, number, string][] = [
        [11, 0, 'z'],
        [12, -1, 'z'],
        [13, -2, 'Z'],
      ]
      zs.slice(0, shown).forEach(([x, y, z]) => free(x, y, z, 2))
      break
    }
    case 'coffee': {
      // The right hand brings the mug up; steam while it cools.
      const isSip = t % 44 < 10
      mouth = 'u'
      if (isSip) eyes = ['-', '-']
      hand('R', 'gone')
      const mx = isSip ? 9 : 11
      at(mx, 3, '[_]')
      at(mx + 1, 4, '|')
      at(11, 5, isSip ? "'" : '.')
      if (!isSip) {
        const f = Math.floor(t / 4) % 2
        free(12, 2, f ? '(' : ')', 2)
        free(12, 1, f ? ')' : '(', 2)
      }
      break
    }
  }

  const isAwake = mood !== 'sleep' && mood !== 'done' && mood !== 'error'
  if (isBlink && isAwake) eyes = ['-', '-']
  at(6 + shift, 2, eyes[0])
  at(8 + shift, 2, eyes[1])
  if (!(mood === 'coffee' && t % 44 < 10)) at(7, 3, mouth)
}

// ------------------------------------------------------------- the paper

const SHEETS_7 = ['[_____]', ' [____]', '|=====|', '[____] ', ' |___| ', '[=====]', '|_____|']
const SHEETS_5 = ['[___]', '|===|', ' [__]', '[__] ', '|___|']

const drawStack = (
  c: Canvas,
  x: number,
  bottom: number,
  height: number,
  width: 5 | 7,
  seed: number,
  sway: number,
  isSnowy: boolean,
) => {
  const sheets = width === 7 ? SHEETS_7 : SHEETS_5
  for (let i = 0; i < height; i++) {
    const lean = i >= height - 3 ? sway : 0
    put(c, x + lean, bottom - i, cyc(sheets, hash(i * 31 + seed)))
  }
  const cap = isSnowy
    ? width === 7
      ? '.~~~~~.'
      : '.~~~.'
    : width === 7
      ? ' _____ '
      : ' ___ '
  put(c, x + sway, bottom - height, cap, 1)
}

// ------------------------------------------------------------- the scene

/** The room, the desk, the stacks and the worker, without the weather. */
export const composeScene = (
  p: SceneProps,
  t: number,
  shownLeft: number,
  shownRight: number,
  w: number,
  h: number,
): Canvas => (p.mode === 'mini' ? composeMini(p, t, shownLeft, shownRight, w, h) : composeFull(p, t, shownLeft, shownRight, w, h))

const composeFull = (p: SceneProps, t: number, sl: number, sr: number, w: number, h: number) => {
  const c = canvas(w, h)
  const yD = h >= 12 ? h - 4 : h - 2
  const deskW = Math.min(w, Math.max(Math.min(w - 2, 38), 20))
  const deskX = Math.floor((w - deskW) / 2)
  const sw: 5 | 7 = deskW >= 33 ? 7 : 5

  // Floor and desk.
  put(c, 0, h - 1, '─'.repeat(w), 2)
  put(c, deskX, yD, '═'.repeat(deskW))
  for (let y = yD + 1; y < h - 1; y++) {
    put(c, deskX + 1, y, '║')
    put(c, deskX + deskW - 2, y, '║')
  }
  if (yD + 1 < h - 1) {
    put(c, deskX + 1, h - 1, '╨')
    put(c, deskX + deskW - 2, h - 1, '╨')
  }

  // The stacks: left for the context window, right for the turns.
  const most = Math.max(1, yD - 1)
  const tall = (f: number) => Math.max(1, Math.min(most, Math.round(f * most)))
  const hl = tall(sl)
  const hr = tall(sr)
  const swing = cyc([0, 0, 1, 1, 0, 0, -1, -1], Math.floor(t / 5))
  const isSnowy = p.weather === 'snow'
  drawStack(c, deskX + 1, yD - 1, hl, sw, 7, hl >= most * 0.6 ? swing : 0, isSnowy)
  drawStack(c, deskX + deskW - 1 - sw, yD - 1, hr, sw, 13, hr >= most * 0.6 ? -swing : 0, isSnowy)

  // The worker, then the mug they are not holding.
  const px = Math.floor((w - BODY_W) / 2)
  const py = yD - BODY_H
  drawPerson(c, px, py, p.mood, t)
  if (p.mood !== 'coffee') {
    const mx = px + BODY_W - 1
    if ([0, 1, 2].every(i => isFree(c, mx + i, yD - 1))) {
      put(c, mx, yD - 1, '[_]')
      put(c, mx + 1, yD - 2, cyc(['(', ')', ' '], Math.floor(t / 6)), 2, true)
    }
  }
  return c
}

// 16 by 3: a glance of the same scene for the room beside the prompt.
const composeMini = (p: SceneProps, t: number, sl: number, sr: number, w: number, h: number) => {
  const c = canvas(w, h)
  const base = h - 1
  const cx = Math.floor(w / 2)
  const fx = cx - 3

  // Stacks: one or two sheets at each edge.
  const sheets = (f: number) => (f > 0.5 ? 2 : 1)
  for (let i = 0; i < sheets(sl); i++) put(c, 0, base - i, i % 2 ? '[]' : '==')
  for (let i = 0; i < sheets(sr); i++) put(c, w - 2, base - i, i % 2 ? '[]' : '==')

  const isBlink = t % 47 < 2
  let face = '(o.o)'
  let body = '/[___]\\'
  const above = (x: number, s: string, style = 1) => put(c, fx + x, base - 2, s, style, true)
  const beside = (x: number, s: string, style = 1) => put(c, fx + x, base - 1, s, style)

  switch (p.mood) {
    case 'code':
      face = '(o_o)'
      body = t % 2 ? '/[___]\\' : '|[___]|'
      above(1 + (t % 5), cyc([...GLYPHS], t), 2)
      break
    case 'think': {
      body = Math.floor(t / 3) % 2 ? '/[___]\\' : '|[___]|'
      above(6, 'o' + '...'.slice(0, Math.floor(t / 5) % 4), 2)
      break
    }
    case 'read':
      face = cyc(['(oo.)', '(o.o)', '(.oo)', '(o.o)'], Math.floor(t / 6))
      break
    case 'error':
      face = '(>_<)'
      body = '/[___] '
      beside(6, Math.floor(t / 3) % 2 ? 'm' : '/')
      beside(-1, Math.floor(t / 2) % 2 ? ',' : "'")
      if (t % 8 < 6) above(2, '?!', 3)
      break
    case 'ask':
      body = '/[___] '
      beside(6, Math.floor(t / 4) % 2 ? '/' : '|')
      if (t % 12 < 9) above(6, '?', 3)
      break
    case 'done':
      face = '(^o^)'
      body = ' [___] '
      beside(0, '\\')
      beside(6, '/')
      above(0, Math.floor(t / 3) % 2 ? '*' : '+', 3)
      above(6, Math.floor(t / 3) % 2 ? '+' : '*', 3)
      break
    case 'sleep':
      face = '(-.-)'
      above(6, 'zzZ'.slice(0, Math.floor(t / 6) % 4), 2)
      break
    case 'coffee': {
      const isSip = t % 44 < 10
      face = isSip ? '(-.-)' : '(o.o)'
      body = '/[___] '
      beside(6, isSip ? 'c[]' : ' c[]')
      if (!isSip) above(8, Math.floor(t / 4) % 2 ? '(' : ')', 2)
      break
    }
  }
  if (isBlink && p.mood !== 'sleep' && p.mood !== 'error' && p.mood !== 'done') {
    face = face[0] + '-' + face[2] + '-' + face[4]
  }
  put(c, fx + 1, base - 1, face)
  put(c, fx, base, body)
  return c
}

// ------------------------------------------------------------- the weather

export type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  ch: string
  /** A phase for drift, or a fog band's length. */
  ph: number
  isFar: boolean
}

export type Sky = {
  kind: WeatherKind
  isHeavy: boolean
  w: number
  h: number
  parts: Particle[]
  /** Frames left of a lightning flash, and where it strikes. */
  flash: number
  boltX: number
}

const CLOUDS = [
  [' .--. ', '(____)'],
  ['  .-~~-. ', ' (      )', "  '-..-' "],
  ['(_~_)'],
]

export const initSky = (
  kind: WeatherKind,
  isHeavy: boolean,
  w: number,
  h: number,
  rnd: () => number = Math.random,
  density = 1,
): Sky => {
  const area = w * h * density
  const parts: Particle[] = []
  const spawn = (n: number, make: () => Particle) => {
    for (let i = 0; i < n; i++) parts.push(make())
  }
  switch (kind) {
    case 'snow':
      spawn(Math.round(area * (isHeavy ? 0.07 : 0.035)), () => {
        const isFar = rnd() < 0.45
        return {
          x: rnd() * w,
          y: rnd() * h,
          vx: (rnd() - 0.5) * 0.08,
          vy: (isFar ? 0.12 : 0.22) + rnd() * 0.15 + (isHeavy ? 0.08 : 0),
          ch: isFar ? '.' : rnd() < 0.7 ? '*' : '.',
          ph: rnd() * 6.28,
          isFar,
        }
      })
      break
    case 'rain':
    case 'storm': {
      const isHard = isHeavy || kind === 'storm'
      spawn(Math.round(area * (isHard ? 0.06 : 0.03)), () => {
        const isFar = rnd() < 0.5
        return {
          x: rnd() * w,
          y: rnd() * h,
          vx: isHard ? -0.45 : -0.25,
          vy: (isFar ? 0.7 : 1.1) + rnd() * 0.4,
          ch: isFar ? "'" : '/',
          ph: 0,
          isFar,
        }
      })
      break
    }
    case 'fog':
      spawn(Math.max(2, Math.round(h / (isHeavy ? 2 : 3))), () => ({
        x: rnd() * w,
        y: Math.floor(rnd() * h),
        vx: 0.04 + rnd() * 0.08,
        vy: 0,
        ch: rnd() < 0.5 ? '~' : '-',
        ph: 4 + Math.floor(rnd() * 9),
        isFar: true,
      }))
      break
    case 'cloudy': {
      const isTiny = h <= 4
      spawn(Math.max(1, Math.round(w / (isTiny ? 14 : 16))), () => ({
        x: rnd() * w,
        y: isTiny ? 0 : Math.floor(rnd() * Math.max(1, Math.min(5, h / 4))),
        vx: 0.03 + rnd() * 0.05,
        vy: 0,
        ch: isTiny ? '2' : rnd() < 0.5 ? '0' : '1',
        ph: 0,
        isFar: true,
      }))
      break
    }
    case 'clear':
      // A bird or two crossing a clear day.
      spawn(h > 4 ? Math.max(1, Math.round(w / 30)) : 0, () => ({
        x: rnd() * w,
        y: Math.floor(rnd() * Math.max(1, h / 3)),
        vx: 0.12 + rnd() * 0.1,
        vy: 0,
        ch: 'B',
        ph: rnd() * 6.28,
        isFar: true,
      }))
      break
  }
  return { kind, isHeavy, w, h, parts, flash: 0, boltX: 0 }
}

/** Most flakes resting on things at once, in a sky this wide. */
const restingMost = (w: number) => Math.round(w * 1.2)

/**
 * One frame on: flakes and drops fall, land on what the scene drew, and start
 * again on top. A drop that lands leaves a splash for two frames; a flake
 * rests where it landed (on a head, a lid, a stack) and melts a little later.
 */
export const stepSky = (sky: Sky, scene: Canvas, t: number, rnd: () => number = Math.random): Sky => {
  const { w, h } = sky
  const isFalling = sky.kind === 'snow' || sky.kind === 'rain' || sky.kind === 'storm'
  const parts: Particle[] = []
  const marks: Particle[] = []
  let resting = sky.parts.filter(p => p.ch === 'P').length
  for (const p of sky.parts) {
    if (p.ch === 'S' || p.ch === 'P') {
      if (p.ph > 1) parts.push({ ...p, ph: p.ph - 1 })
      continue
    }
    if (!isFalling) {
      const span = p.ch === '0' || p.ch === '1' || p.ch === '2' ? 10 : p.ch === 'B' ? 2 : p.ph
      const x = p.x + p.vx
      parts.push({ ...p, x: x > w + 1 ? -span : x })
      continue
    }
    const drift = sky.kind === 'snow' ? Math.sin(t * 0.12 + p.ph) * 0.12 : 0
    let x = p.x + p.vx + drift
    const y = p.y + p.vy
    if (x < 0) x += w
    if (x >= w) x -= w
    const cx = Math.floor(x)
    const cy = Math.floor(y)
    const st = cy >= 0 && cy < h ? scene.st[cy * w + cx] : 0
    const hasHit = cy >= 0 && cy < h && st !== undefined && st !== 0 && st !== 2 && st !== 5
    if (!hasHit && cy < h) {
      parts.push({ ...p, x, y })
      continue
    }
    // Landed: on something drawn, or at the bottom edge.
    const at = { x: cx, y: Math.min(cy, h) - 1, vx: 0, vy: 0, isFar: false }
    if (sky.kind === 'snow' && hasHit && resting < restingMost(w)) {
      marks.push({ ...at, ch: 'P', ph: 25 + Math.floor(rnd() * 40) })
      resting += 1
    } else if (sky.kind !== 'snow' && !p.isFar) {
      marks.push({ ...at, ch: 'S', ph: 2 })
    }
    parts.push({ ...p, x: rnd() * w, y: -rnd() * 2 })
  }
  parts.push(...marks)
  let { flash, boltX } = sky
  if (flash > 0) flash -= 1
  else if (sky.kind === 'storm' && rnd() < (sky.isHeavy ? 0.025 : 0.014)) {
    flash = 4
    // It slants left as it falls: start far enough right to stay inside.
    const lean = Math.floor(boltLength(h) / 2)
    boltX = Math.min(w - 2, lean + 1 + Math.floor(rnd() * Math.max(1, w - lean - 3)))
  }
  return { ...sky, parts, flash, boltX }
}

const SUN = [
  ['\\ | /', '- O -', '/ | \\'],
  ['  |  ', '- O -', '  |  '],
]
const MOON = [' .--', '($$ ', " `--"]
const BOLT = [' /', '/_', ' /', '/ ']
/** A bolt reaches about halfway down: longer in a taller sky. */
const boltLength = (h: number) => Math.max(4, Math.min(30, Math.floor(h / 2)))

/** Paints the sky into the blank cells the scene left. */
export const drawSky = (c: Canvas, sky: Sky, t: number, isNight: boolean) => {
  const isMini = c.h <= 4
  if (sky.kind === 'clear' || sky.kind === 'cloudy') {
    if (sky.kind === 'clear' && !isMini) {
      if (isNight) MOON.forEach((row, i) => put(c, c.w - 6, i, row, 1, true))
      else {
        cyc(SUN, Math.floor(t / 10)).forEach((row, i) => put(c, 1, i, row, 2, true))
        put(c, 3, 1, 'O', 3, true)
      }
    }
    // Stars at night, from fixed spots that twinkle.
    if (isNight) {
      const n = Math.max(2, Math.round((c.w * c.h) / 70))
      for (let i = 0; i < n; i++) {
        const x = hash(i * 7 + 1) % c.w
        const y = hash(i * 13 + 5) % Math.max(1, Math.ceil(c.h * (isMini ? 0.5 : 0.6)))
        const isLit = (t + i * 13) % 30 < 2
        put(c, x, y, isLit ? '*' : '.', isLit ? 1 : 2, true)
      }
    }
  }
  for (const p of sky.parts) {
    const x = Math.floor(p.x)
    const y = Math.floor(p.y)
    if (p.ch === 'S') {
      put(c, x, y, p.ph > 1 ? ',' : '.', 2, true)
    } else if (p.ch === 'P') {
      put(c, x, y, p.ph > 6 ? '.' : ',', p.ph > 6 ? 1 : 2, true)
    } else if (p.ch === 'B') {
      if (!isNight) put(c, x, y, Math.floor((t + p.ph * 3) / 3) % 2 ? 'v' : '-', 2, true)
    } else if (p.ch === '0' || p.ch === '1' || p.ch === '2') {
      cyc(CLOUDS, Number(p.ch)).forEach((row, i) => put(c, x, y + i, row, 2, true))
    } else if (sky.kind === 'fog') {
      for (let i = 0; i < p.ph; i++) {
        if (i % 4 !== 3) put(c, (x + i + c.w) % c.w, y, p.ch, 2, true)
      }
    } else {
      put(c, x, y, p.ch, p.isFar ? 2 : 1, true)
      // A near drop leaves a streak behind it.
      if (p.ch === '/' && !p.isFar) put(c, x + 1, y - 1, '/', 2, true)
    }
  }
  if (sky.flash > 0) {
    if (!isMini) {
      const length = boltLength(c.h)
      for (let i = 0; i < length; i++) put(c, sky.boltX - Math.floor(i / 2), i, cyc(BOLT, i), 3, true)
    }
    if (sky.flash >= 3) {
      for (let k = 0; k < c.st.length; k++) {
        if (c.st[k] === 1) c.st[k] = 3
        else if (c.st[k] === 2) c.st[k] = 1
      }
    }
  }
}

/** A canvas as rows of runs of one style, ready to become Text. */
export const toRuns = (c: Canvas): Run[][] => {
  const rows: Run[][] = []
  for (let y = 0; y < c.h; y++) {
    const runs: Run[] = []
    for (let x = 0; x < c.w; x++) {
      const k = y * c.w + x
      const st = c.st[k] ?? 0
      const ch = c.ch[k] ?? ' '
      const style: Run['style'] = st === 2 ? 'dim' : st === 3 ? 'bold' : 'ink'
      const last = runs[runs.length - 1]
      if (last && last.style === style) last.text += ch
      else runs.push({ text: ch, style })
    }
    rows.push(runs)
  }
  return rows
}

/** One still frame, for surfaces that draw no `Client`. */
export const stillFrame = (p: SceneProps, w: number, h: number): Run[][] => {
  const scene = composeScene(p, 0, p.left, p.right, w, h)
  const sky = initSky(p.weather, p.isHeavy, w, h, seeded(w * 131 + h))
  drawSky(scene, sky, 0, p.isNight)
  return toRuns(scene)
}

// ------------------------------------------------------------- words

/** wttr.in's WWO condition codes, folded into the six skies drawn here. */
export const skyOfCode = (code: number): { kind: WeatherKind; isHeavy: boolean } => {
  const heavy = new Set([230, 305, 308, 335, 338, 356, 359, 365, 371, 377, 389, 395])
  const isHeavy = heavy.has(code)
  if (code === 113) return { kind: 'clear', isHeavy }
  if ([116, 119, 122].includes(code)) return { kind: 'cloudy', isHeavy: code !== 116 }
  if ([143, 248, 260].includes(code)) return { kind: 'fog', isHeavy: code !== 143 }
  if ([200, 386, 389].includes(code)) return { kind: 'storm', isHeavy }
  const snow = [179, 182, 185, 227, 230, 317, 320, 323, 326, 329, 332, 335, 338, 350, 362, 365, 368, 371, 374, 377, 392, 395]
  if (snow.includes(code)) return { kind: 'snow', isHeavy }
  const rain = [176, 263, 266, 281, 284, 293, 296, 299, 302, 305, 308, 311, 314, 353, 356, 359]
  if (rain.includes(code)) return { kind: 'rain', isHeavy }
  return { kind: 'cloudy', isHeavy: false }
}

export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'cloudy', 'fog', 'rain', 'snow', 'storm']

export const isWeatherKind = (s: string): s is WeatherKind => (WEATHER_KINDS as readonly string[]).includes(s)

export const MOOD_WORDS: Record<Mood, string> = {
  coffee: 'coffee break',
  think: 'thinking',
  code: 'coding',
  read: 'reading',
  error: 'oops',
  ask: 'needs you',
  done: 'done',
  sleep: 'dozing',
}
