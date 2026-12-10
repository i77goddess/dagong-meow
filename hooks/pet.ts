// The desk pet: a small creature at a laptop between two paper stacks, drawn
// into the lower-right corner above the prompt, and in the /meow pane. Pure,
// like art.ts: the `Client` in scene.tsx animates it.

import type { Mood, Species, WeatherKind } from '../types'
import { SHEETS_5, canvas, cyc, drawSky, hash, initSky, put, seeded, sheetOf, toRuns, type Canvas, type Run } from './art'

export type PetProps = {
  mode: 'pet'
  species: Species
  mood: Mood
  weather: WeatherKind
  isHeavy: boolean
  isNight: boolean
  left: number
  right: number
  /** The desk's labels: context fill in percent, and turns. */
  ctx: number | null
  turns: number
  /** The plan's rate-limit windows, percent used; null without a reading. */
  fiveHour: number | null
  week: number | null
  /** Whether the weather fills the whole window: the sky button shows which way it goes. */
  isWide: boolean
  /** Whether it moves house when text covers its desk. */
  isRoaming: boolean
  /** The desk's size; the Client's region may be larger, the room it roams in. */
  cols: number
  rows: number
  /** The room the desk moves in, the Client's own size; absent, the desk's. */
  roomCols?: number
  roomRows?: number
  /** In the /meow pane: the bottom row has the meters alone, as the buttons work the corner's pet. */
  isPane?: true
}

/** The /meow pane: the corner's desk, centred at the bottom of a wider sky. */
export type PaneProps = Omit<PetProps, 'mode' | 'isPane' | 'roomCols' | 'roomRows'> & { mode: 'pane' }

/** The pane's desk: the corner's own size, so the two look alike. */
export const PANE_DESK = { cols: 36, rows: 11 } as const

/** The folded pet: one small chip in the corner, clicked to unfold. */
export type ChipProps = {
  mode: 'chip'
  species: Species
  weather: WeatherKind
}

const FACES: Record<Species, string> = { cat: '=^.^=', owl: '(O,O)', robot: '[o_o]', human: '(^_^)' }
const SKY_MARK: Record<WeatherKind, string> = { clear: 'o', cloudy: '~', fog: '=', rain: '/', snow: '*', storm: '!' }

export const chipText = (p: ChipProps) => `[${SKY_MARK[p.weather]} ${FACES[p.species]}]`

/**
 * The pet's buttons, on the bottom row's right end: the sky (^ spreads the
 * weather over the whole window, v brings it back over the pet), fold, close.
 */
const BUTTONS = '[^|-|x]'

/** The bottom row: the meters, then the buttons, with the columns each button answers on. */
export const hudOf = (p: PetProps, w: number) => {
  const pc = (n: number | null) => (n === null ? '--' : `${Math.round(n)}%`)
  const wide = [`ctx ${pc(p.ctx)}`, `5h ${pc(p.fiveHour)}`, `wk ${pc(p.week)}`].join(' ')
  const tight = [`c${pc(p.ctx)}`, `5h${pc(p.fiveHour)}`, `w${pc(p.week)}`].join(' ')
  const room = p.isPane ? w : w - BUTTONS.length - 1
  const meters = wide.length <= room ? wide : tight.length <= room ? tight : tight.slice(0, Math.max(0, room))
  const at = w - BUTTONS.length
  return { meters, at, sky: [at, at + 1] as const, hide: [at + 2, at + 4] as const, close: [at + 5, at + 6] as const }
}

/** The meters and the buttons, on one row of `c`. */
export const drawHud = (c: Canvas, p: PetProps, w: number, row: number) => {
  const hud = hudOf(p, w)
  put(c, 0, row, '$'.repeat(w))
  let x = 0
  for (const word of hud.meters.split(' ')) {
    const n = word.match(/(\d+)%$/)
    put(c, x, row, word, n && Number(n[1]) >= 80 ? 3 : 2)
    x += word.length + 1
  }
  if (p.isPane) return
  put(c, hud.at, row, BUTTONS, 2)
  put(c, hud.at + 1, row, p.isWide ? 'v' : '^', 3)
  put(c, hud.at + 3, row, '-', 3)
  put(c, hud.at + 5, row, 'x', 3)
}

/** The bottom row alone: what stays in the corner while the pet roams the screen. */
export const composeStrip = (p: PetProps, w: number): Canvas => {
  const c = canvas(w, 1)
  drawHud(c, p, w, 0)
  return c
}

/** Which button, if any, a click on the pet's region landed on. */
export const buttonAt = (p: PetProps, w: number, h: number, x: number, y: number): 'sky' | 'hide' | 'close' | null => {
  if (y !== h - 1 || p.isPane) return null
  const hud = hudOf(p, w)
  if (x >= hud.sky[0] && x <= hud.sky[1]) return 'sky'
  if (x >= hud.hide[0] && x <= hud.hide[1]) return 'hide'
  if (x >= hud.close[0] && x <= hud.close[1]) return 'close'
  return null
}

/** The animation's clock and memory, kept by the Client. */
export type PetAnim = {
  t: number
  left: number
  right: number
  /** Frame the mood last changed on, and the frame the pet was last clicked. */
  moodT: number
  petT: number
  /** Moving house: 0 the desk set out, 1 all in the backpack. */
  pack?: number
  /** A line that wins over the mood's. */
  say?: string
}

type Look = {
  /** Three rows, nine wide; L, M, R are the eyes and mouth. */
  head: readonly [string, string, string]
  eye: string
  mouth: string
  /** The mouth when happy. */
  grin: string
  /** What it says when clicked. */
  hi: string
}

const LOOKS: Record<Species, Look> = {
  cat: { head: ['  /\\_/\\  ', ' ($LMR$) ', '  >$^$<  '], eye: 'o', mouth: '.', grin: 'w', hi: 'purr~' },
  owl: { head: ['  ,___,  ', '  (LMR)  ', '  /)_(\\  '], eye: 'O', mouth: ',', grin: 'v', hi: 'hoot!' },
  robot: { head: ['   _|_   ', '  [LMR]  ', '  -|=|-  '], eye: 'o', mouth: '_', grin: 'u', hi: 'beep boop' },
  human: { head: ['  .---.  ', '  (LMR)  ', "  '-.-'  "], eye: 'o', mouth: '_', grin: 'v', hi: 'hi there!' },
}

const LINES: Record<Mood, readonly string[]> = {
  think: ['hmm...', 'let me think', 'thinking...'],
  code: ['tap tap tap', 'typing!', 'on it!'],
  read: ['reading...', 'looking around', 'grep grep'],
  error: ['uh oh', 'bug?!', 'hmm, no...'],
  ask: ['need you!', 'your call?', 'ok to go?'],
  done: ['done!', 'ta-da!', 'ship it!'],
  coffee: ['coffee time', 'brb', 'cozy~'],
  sleep: [],
}

const SKY_TALK: Record<WeatherKind, readonly string[]> = {
  snow: ["it's snowing!", 'so cold brr'],
  rain: ['rainy day...', 'drip drop'],
  storm: ['eek, thunder', 'stay inside!'],
  fog: ['so foggy', "can't see a thing"],
  cloudy: ['cloudy today', 'grey skies'],
  clear: ['nice day!', 'sunny~'],
}

const GLYPHS = '{}();<>/=+01*#'
const TALK_FRAMES = 28
const PET_FRAMES = 24
const IDLE_SEGMENT = 55

type Idle = 'sip' | 'chat' | 'stretch' | 'yawn'

/** What the pet is up to while idle, a new pick every few seconds. */
export const idleAction = (t: number): Idle =>
  cyc<Idle>(['sip', 'sip', 'chat', 'stretch', 'sip', 'yawn'], hash(Math.floor(t / IDLE_SEGMENT)))

const bubble = (c: Canvas, cx: number, top: number, text: string) => {
  const words = text.slice(0, Math.max(1, c.w - 4))
  const bw = words.length + 4
  const bx = Math.max(0, Math.min(c.w - bw, cx - Math.floor(bw / 2)))
  if (top >= 0) {
    put(c, bx, top, '╭' + '─'.repeat(bw - 2) + '╮')
    put(c, bx, top + 1, '│$' + words.replace(/ /g, '$') + '$│')
    const tail = Math.max(bx + 1, Math.min(bx + bw - 2, cx))
    put(c, bx, top + 2, '╰' + '─'.repeat(bw - 2) + '╯')
    put(c, tail, top + 2, 'v')
  } else if (top + 1 >= 0) {
    put(c, bx, top + 1, '<$' + words.replace(/ /g, '$') + '$>')
  } else {
    // No room above the head: one line on the top row, beside the ears.
    const line = '<$' + words.replace(/ /g, '$') + '$>'
    const right = cx + 5
    const x = right + line.length <= c.w ? right : Math.max(0, cx - 5 - line.length)
    put(c, x, 0, line)
  }
}

export const composePet = (p: PetProps, a: PetAnim, w: number, h: number): Canvas => {
  const c = canvas(w, h)
  const look = LOOKS[p.species]
  const { t } = a
  const cx = Math.floor(w / 2)
  // The bottom row holds the meters and buttons; the desk stands on it.
  const hudRow = h - 1
  const desk = h - 2
  const lidTop = h - 4
  const lidBot = h - 3
  const headTop = h - 7
  const hx = cx - 4

  // The desk, its edge labelled under each stack.
  put(c, 0, desk, '═'.repeat(w), 2)
  const label = (x: number, s: string) => put(c, x + Math.max(0, Math.floor((5 - s.length) / 2)), desk, s, 2)

  // Paper: left for the context window, right for the turns.
  const most = Math.max(1, Math.min(8, h - 5))
  const tall = (f: number) => Math.max(1, Math.min(most, Math.round(f * most)))
  // The pane's sheets and picker: on a full sheet, short ones scattered.
  const stack = (x: number, n: number, seed: number) => {
    const sway = n >= most && Math.floor(t / 7) % 4 === 1 ? 1 : 0
    for (let i = 0; i < n; i++) put(c, x + (i >= n - 2 ? sway : 0), lidBot - i, sheetOf(SHEETS_5, i, seed))
    put(c, x + sway, lidBot - n, p.weather === 'snow' ? '.~~~.' : ' ___ ')
  }
  // Packing: the stacks go into the bag first, then the laptop and the mug.
  const pack = a.pack ?? 0
  const kept = (n: number) => (pack <= 0 ? n : Math.round(n * Math.max(0, 1 - pack * 1.6)))
  if (kept(tall(a.left)) > 0) stack(0, kept(tall(a.left)), 7)
  if (kept(tall(a.right)) > 0) stack(w - 5, kept(tall(a.right)), 13)
  label(w - 5, `${p.turns}`)
  drawHud(c, p, w, hudRow)

  // The laptop, its back to us, and the head above it; half packed, the bag.
  if (pack < 0.6) {
    put(c, cx - 3, lidTop, '┌─────┐')
    put(c, cx - 3, lidBot, '│$$*$$│')
  } else {
    put(c, cx - 1, lidTop, '.-.')
    put(c, cx - 2, lidBot, '[###]')
  }
  look.head.forEach((row, i) => put(c, hx, headTop + i, row.replace(/[LMR]/g, '$')))
  const face = look.head[1]
  const lb = hx + face.search(/[([]/)
  const rb = hx + Math.max(face.lastIndexOf(')'), face.lastIndexOf(']'))
  const eyeAt = hx + face.indexOf('L')
  const at = (x: number, y: number, s: string, style = 1) => put(c, x, y, s, style)
  const free = (x: number, y: number, s: string, style = 1) => put(c, x, y, s, style, true)

  // Paws on the keys; a paw is up one row while it strikes.
  const paw = (side: 'L' | 'R', how: 'down' | 'up' | 'gone') => {
    const x = side === 'L' ? cx - 4 : cx + 4
    if (how === 'down') at(x, lidBot, 'm')
    if (how === 'up') at(x, lidTop, 'm')
  }

  const isPetted = a.petT > 0 && t - a.petT < PET_FRAMES
  const isFresh = t - a.moodT < TALK_FRAMES
  const idle = idleAction(t)
  let eyes: [string, string] = [look.eye, look.eye]
  let mouth = look.mouth
  const lines = LINES[p.mood]
  let say: string | null = isFresh && lines.length > 0 ? cyc(lines, hash(a.moodT)) : null
  let hasMug = true

  switch (p.mood) {
    case 'code': {
      eyes = ['=', '=']
      const up = t % 2 === 0
      paw('L', up ? 'up' : 'down')
      paw('R', up ? 'down' : 'up')
      for (let k = 0; k < 3; k++) {
        const ph = (t + k * 3) % 9
        const gen = Math.floor((t + k * 3) / 9)
        const x = (gen + k) % 2 ? cx + 5 + ((gen + k) % 2) : cx - 6 - ((gen * 3 + k) % 2)
        free(x, lidTop - Math.floor(ph / 2), cyc([...GLYPHS], gen * 7 + k * 5), 2)
      }
      break
    }
    case 'think': {
      const up = Math.floor(t / 3) % 2 === 0
      paw('L', up ? 'up' : 'down')
      paw('R', up ? 'down' : 'up')
      if (!say) {
        const n = Math.floor(t / 5) % 4
        if (n > 0) free(rb + 1, headTop, '.', 2)
        if (n > 1) free(rb + 2, headTop - 1, 'o', 2)
        if (n > 2) free(rb + 3, headTop - 2, 'O', 2)
      }
      break
    }
    case 'read': {
      // A sheet held up in one paw, its lines turning over.
      paw('R', 'down')
      const bob = Math.floor(t / 8) % 2
      at(lb - 4, headTop + 1 + bob, Math.floor(t / 16) % 2 ? '[=]' : '[-]')
      at(lb - 1, headTop + 2 + bob, 'm')
      eyes = Math.floor(t / 6) % 3 === 0 ? ['.', '.'] : [look.eye, look.eye]
      break
    }
    case 'error': {
      eyes = ['>', '<']
      mouth = '_'
      paw('L', 'down')
      const scratch = Math.floor(t / 3) % 2
      at(rb + 1 - scratch, headTop - scratch + 1, 'm')
      at(rb + 1, headTop + 2, '/')
      const drop = Math.floor(t / 2) % 4
      free(lb - 1, headTop + drop, drop < 3 ? "'" : ',')
      if (!say && t % 8 < 6) free(cx - 1, headTop - 1, '?!', 3)
      break
    }
    case 'ask': {
      eyes = ['O', 'O']
      paw('L', 'down')
      const wave = Math.floor(t / 4) % 2
      at(rb + 1, headTop + 2, '/')
      at(rb + 2 - wave, headTop + 1 - wave, 'm')
      say = cyc(LINES.ask, hash(a.moodT))
      break
    }
    case 'done': {
      eyes = ['^', '^']
      mouth = look.grin
      at(lb - 1, headTop + 1, '\\')
      at(rb + 1, headTop + 1, '/')
      const s = Math.floor(t / 3) % 2
      free(lb - 2, headTop - 1, s ? '*' : '+', 3)
      free(rb + 2, headTop - 1, s ? '+' : '*', 3)
      break
    }
    case 'sleep': {
      eyes = ['-', '-']
      paw('L', 'down')
      paw('R', 'down')
      const n = Math.floor(t / 6) % 4
      if (n > 0) free(rb + 1, headTop, 'z', 2)
      if (n > 1) free(rb + 2, headTop - 1, 'z', 2)
      if (n > 2) free(rb + 3, headTop - 2, 'Z', 2)
      break
    }
    case 'coffee': {
      paw('L', 'down')
      if (idle === 'sip') {
        const isSip = t % 44 < 10
        hasMug = false
        if (isSip) eyes = ['-', '-']
        const mx = isSip ? rb : rb + 1
        at(mx, headTop + 1, '[_]')
        at(mx + 1, headTop + 2, 'm')
        if (!isSip) {
          const f = Math.floor(t / 4) % 2
          free(mx + 1, headTop, f ? '(' : ')', 2)
          free(mx + 1, headTop - 1, f ? ')' : '(', 2)
        }
      } else if (idle === 'stretch') {
        eyes = ['-', '-']
        mouth = 'o'
        at(lb - 1, headTop + 1, '\\')
        at(rb + 1, headTop + 1, '/')
      } else if (idle === 'yawn') {
        eyes = t % IDLE_SEGMENT < 25 ? ['-', '-'] : [look.eye, look.eye]
        mouth = t % IDLE_SEGMENT < 25 ? 'O' : look.mouth
        paw('R', 'down')
      } else {
        paw('R', 'down')
        if (t % IDLE_SEGMENT < 40) say = cyc(SKY_TALK[p.weather], hash(Math.floor(t / IDLE_SEGMENT)))
      }
      break
    }
  }

  // Clicked: a happy face, a hello and hearts rising.
  if (isPetted) {
    eyes = ['^', '^']
    mouth = look.grin
    say = look.hi
    const rise = Math.floor((t - a.petT) / 4)
    free(rb + 1, headTop + 1 - rise, '<3', 3)
    if (rise > 1) free(lb - 3, headTop + 3 - rise, '<3', 2)
  }

  const canBlink = p.mood !== 'sleep' && p.mood !== 'done' && p.mood !== 'error' && !isPetted
  if (canBlink && t % 47 < 2) eyes = ['-', '-']
  at(eyeAt, headTop + 1, eyes[0])
  at(eyeAt + 1, headTop + 1, mouth)
  at(eyeAt + 2, headTop + 1, eyes[1])

  if (pack >= 0.4) hasMug = false
  if (a.say) say = a.say
  if (hasMug && p.mood !== 'coffee') {
    put(c, cx + 5, lidBot, '[_]', 1, true)
    free(cx + 6, lidTop, cyc(['(', ')', ' '], Math.floor(t / 6)), 2)
  } else if (hasMug) {
    put(c, cx + 5, lidBot, '[_]', 1, true)
  }

  if (say) bubble(c, cx, headTop - 3, say)
  return c
}

/** Copies what `from` drew onto `to`, its top-left at x, y. */
export const blit = (to: Canvas, from: Canvas, x: number, y: number, rows = from.h) => {
  for (let j = 0; j < Math.min(rows, from.h); j++) {
    for (let i = 0; i < from.w; i++) {
      const st = from.st[j * from.w + i] ?? 0
      const xx = x + i
      const yy = y + j
      if (st === 0 || xx < 0 || yy < 0 || xx >= to.w || yy >= to.h) continue
      to.ch[yy * to.w + xx] = from.ch[j * from.w + i] ?? ' '
      to.st[yy * to.w + xx] = st
    }
  }
}

/**
 * The /meow pane: the corner's desk at the corner's size, centred at the
 * bottom, with the meters alone on its bottom row; the rest is sky.
 */
export const composePane = (p: PaneProps, a: PetAnim, w: number, h: number): Canvas => {
  const c = canvas(w, h)
  const dw = Math.min(w, PANE_DESK.cols)
  const dh = Math.min(h, PANE_DESK.rows)
  const desk = composePet({ ...p, mode: 'pet', isPane: true, cols: dw, rows: dh }, a, dw, dh)
  blit(c, desk, Math.floor((w - dw) / 2), h - dh)
  return c
}

/** A pane's twister stands level with the desk's edge, on the meters' row. */
export const paneGround = (h: number) => h - 1

/** One still frame of the pane, for surfaces that draw no `Client`. */
export const paneStillFrame = (p: PaneProps, w: number, h: number): Run[][] => {
  const c = composePane(p, { t: 0, left: p.left, right: p.right, moodT: 0, petT: 0 }, w, h)
  drawSky(c, initSky(p.weather, p.isHeavy, w, h, seeded(w * 131 + h)), 0, p.isNight, paneGround(h))
  return toRuns(c)
}

const WALK_LINES = ['on my way!', 'too crowded', 'moving out~', 'excuse me!']

/**
 * The pet on the move, in a box the desk's size: the backpack on its back,
 * legs going, dust behind. `facing` is 1 walking right, -1 walking left.
 */
export const composeWalker = (p: PetProps, t: number, facing: 1 | -1, w: number, h: number, walkT: number): Canvas => {
  const c = canvas(w, h)
  const look = LOOKS[p.species]
  const cx = Math.floor(w / 2)
  const ground = h - 2
  const hop = Math.floor(t / 2) % 2
  const top = ground - 4 - hop
  const hx = cx - 4
  look.head.forEach((row, i) => put(c, hx, top + i, row.replace(/[LMR]/g, '$')))
  const face = look.head[1]
  const eyeAt = hx + face.indexOf('L')
  put(c, eyeAt, top + 1, look.eye)
  put(c, eyeAt + 1, top + 1, look.mouth)
  put(c, eyeAt + 2, top + 1, look.eye)
  put(c, hx, top + 3, hop ? '  /   \\  ' : '   | |   ')
  // The bag on its back.
  const bx = facing > 0 ? hx - 2 : hx + 8
  put(c, bx, top + 1, '.-.')
  put(c, bx - (facing > 0 ? 1 : 0), top + 2, '[##]')
  // Dust behind.
  const dx = facing > 0 ? hx - 4 - (t % 3) : hx + 12 + (t % 3)
  put(c, dx, ground, t % 2 ? '.' : ',', 2, true)
  put(c, dx - facing * 2, ground, '.', 2, true)
  if (walkT < 22) bubble(c, cx, top - 3, cyc(WALK_LINES, hash(Math.floor(t / 200))))
  return c
}
