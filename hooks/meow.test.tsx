import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { SHEETS_5, canvas, composeScene, drawSky, gustOf, initSky, mask, put, seeded, sheetOf, skyOfCode, stepSky, type SceneProps } from './art'
import { composePane, composePet, composeWalker, paneGround, type PaneProps, type PetProps } from './pet'
import { PROMPT_ROWS, startWander, stepWander, wanderHome } from './wander'
import { PACK_FRAMES, homeOf, startRoam, stepRoam, type Roam, type Shape } from './roam'

const PANE = {
  plugin: 'dagong-meow',
  component: 'Pane',
  requestId: 'desk',
  props: {
    title: 'Desk',
    isFocused: false,
    bodyColumns: 44,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 24 },
    view: {},
  },
} as const

/** The /meow pane's props, but for what a test sets. */
const PANE_PET: PaneProps = {
  mode: 'pane',
  species: 'cat',
  mood: 'coffee',
  weather: 'clear',
  isHeavy: false,
  isNight: false,
  left: 0.5,
  right: 0.5,
  ctx: 25,
  turns: 3,
  fiveHour: null,
  week: null,
  isWide: false,
  isRoaming: false,
  cols: 44,
  rows: 24,
}

const WTTR = JSON.stringify({
  current_condition: [{ weatherCode: '338', temp_C: '-4', localObsDateTime: '2026-12-08 09:15 PM' }],
  nearest_area: [{ areaName: [{ value: 'Harbin' }] }],
})

/** The engine beneath the mod: just enough for it to start. */
type EngineOptions = {
  toolIsError?: boolean
  ctxPercent?: () => number
  /** When the five-hour window resets; past it, usage leaves the window out, as the engine does. */
  fiveHourResetsAt?: number
}

const engine = (on: On, { toolIsError = false, ctxPercent = () => 25, fiveHourResetsAt }: EngineOptions = {}) => {
  const clock = mock.clock(on)
  mock.store(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('command.register', () => ({ value: { command: 'meow' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => {
    const fiveHour = fiveHourResetsAt === undefined
      ? [{ kind: 'five_hour', percentUsed: 23.5 }]
      : clock.now() < fiveHourResetsAt ? [{ kind: 'five_hour', percentUsed: 23.5, resetsAt: new Date(fiveHourResetsAt).toISOString() }] : []
    const context = { tokens: ctxPercent() * 2_000, window: 200_000, percent: ctxPercent() }
    return { value: { startedAt: 0, context, rateLimits: [...fiveHour, { kind: 'seven_day', percentUsed: 81 }] } }
  })
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: WTTR } }))
  on('tool.call', () => (toolIsError ? { result: {}, isError: true as const } : { result: {} }))
  return clock
}

test("the pane draws the corner pet's desk, animated where a Client can run, a still frame elsewhere", async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const desk = await ui.find({ type: 'Client', key: 'desk' })
    expect(desk?.props).toMatchObject({ props: { mode: 'pane', species: 'cat' } })
    await ui.advance(2_000)
    // The cat at its laptop, the meters under the desk, and no corner buttons.
    expect(await ui.find({ type: 'Text', text: /\/\\_\/\\/, in: 'desk' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /ctx 25%/, in: 'desk' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\[\^\|-\|x\]/, in: 'desk' })).toBeUndefined()
    await ui.unmount()
  }
  for (const surface of ['vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /turns/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\/\\_\/\\/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /═══/ })).toBeDefined()
    await ui.unmount()
  }
})

test('the caption follows the real weather and the session', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'hello', wait: true, origin: { kind: 'composer' } })

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  const line = await ui.find({ type: 'Text', text: /turns/ })
  expect(line?.text).toBe('snow -4°C Harbin · coffee break · ctx 25% · 1 turns')
  await ui.unmount()
})

test('a failed tool call makes the worker sweat, and /meow pins the sky', async ($, on) => {
  engine(on, { toolIsError: true })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.session.state({ status: 'busy' })
  await $.tool.call({ tool: 'Bash', command: 'false' })

  const ui = await $.ui.mount({ ...PANE, surface: 'mobile' })
  expect((await ui.find({ type: 'Text', text: /turns/ }))?.text).toMatch(/oops/)
  await ui.unmount()

  await $.command.run({
    command: 'meow',
    args: 'storm',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })
  const after = await $.ui.mount({ ...PANE, surface: 'mobile' })
  expect((await after.find({ type: 'Text', text: /turns/ }))?.text).toMatch(/^storm · oops/)
  await after.unmount()
})

const CORNER = {
  plugin: 'dagong-meow',
  component: 'BesidePrompt',
  requestId: 'beside',
  // 31 columns: the region is the desk's own 30, so clicks land where the desk is.
  props: { maxColumns: 40, floatRows: 30, floatColumns: 31, isWorking: false, view: {} },
} as const

test('the pet floats in the corner above the prompt, and a click pets it', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...CORNER, surface })
    expect(await ui.find({ type: 'Client', key: 'pet' })).toBeDefined()
    await ui.advance(1_000)
    await ui.pointer({ type: 'down', x: 12, y: 23, button: 'left' })
    await ui.advance(500)
    expect(await ui.find({ type: 'Text', text: /purr~/, in: 'pet' })).toBeDefined()
    await ui.unmount()
  }
})

test('/meow picks the pet and the sky, and leaves the big pane closed', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = (args: string) =>
    $.command.run({ command: 'meow', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })

  expect(await run('owl')).toEqual({ text: 'Your desk pet is now a owl.' })
  const ui = await $.ui.mount({ ...CORNER, surface: 'terminal' })
  await ui.advance(300)
  expect(await ui.find({ type: 'Text', text: /,___,/, in: 'pet' })).toBeDefined()
  await ui.unmount()
  expect(await run('fish')).toMatchObject({ text: expect.stringContaining('Unknown choice') })
})

test('ctx follows each model response of the main loop, mid-turn', async ($, on) => {
  let percent = 25
  engine(on, { ctxPercent: () => percent })
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'tool_use', usage: null }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ctxNow = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
    const text = (await ui.find({ type: 'Text', text: /turns/ }))?.text
    await ui.unmount()
    return text
  }
  const step = async (agentId?: string) => {
    for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'opus', messageCount: 3, agentId })) void _
  }

  expect(await ctxNow()).toContain('ctx 25%')
  percent = 40
  await step('sub-1')
  expect(await ctxNow()).toContain('ctx 25%')
  await step()
  expect(await ctxNow()).toContain('ctx 40%')
})

test('5h clears when its window resets, with no event from the engine', async ($, on) => {
  const clock = engine(on, { fiveHourResetsAt: 60_000 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...CORNER, surface: 'terminal' })
  await ui.advance(300)
  expect(await ui.find({ type: 'Text', text: /5h 24%/, in: 'pet' })).toBeDefined()

  await clock.advance(61_000)
  await ui.advance(300)
  expect(await ui.find({ type: 'Text', text: /5h --.*wk 81%/, in: 'pet' })).toBeDefined()
  await ui.unmount()
})

test('the bottom row shows ctx, 5h and weekly use; its buttons fold, unfold and close the pet', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const run = (args: string) =>
    $.command.run({ command: 'meow', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })

  // 30 columns by 30 rows: the buttons [^|-|x] sit at columns 23 to 29 of the last row.
  const ui = await $.ui.mount({ ...CORNER, surface: 'terminal' })
  await ui.advance(300)
  expect(await ui.find({ type: 'Text', text: /ctx 25%.*5h 24%.*wk 81%.*\[\^\|-\|x\]/, in: 'pet' })).toBeDefined()
  expect(await run('size')).toMatchObject({ text: expect.stringContaining('drawn at 30x11') })

  await ui.pointer({ type: 'down', x: 25, y: 29, button: 'left' })
  await ui.advance(300)
  expect(await ui.find({ type: 'Client', key: 'pet' })).toBeUndefined()
  expect(await ui.find({ type: 'Client', key: 'chip' })).toBeDefined()

  await ui.pointer({ type: 'down', x: 3, y: 0, button: 'left' })
  await ui.advance(300)
  expect(await ui.find({ type: 'Client', key: 'pet' })).toBeDefined()

  await ui.pointer({ type: 'down', x: 29, y: 29, button: 'left' })
  await ui.advance(300)
  expect(await ui.find({ type: 'Client', key: 'pet' })).toBeUndefined()
  expect(await ui.find({ type: 'Client', key: 'chip' })).toBeUndefined()
  await ui.unmount()

  // Closed stays closed in a new session, until /meow show.
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const later = await $.ui.mount({ ...CORNER, surface: 'terminal' })
  expect(await later.find({ type: 'Client', key: 'pet' })).toBeUndefined()
  await run('show')
  await later.advance(300)
  expect(await later.find({ type: 'Client', key: 'pet' })).toBeDefined()
  await later.unmount()
})

const UNDERLAY = {
  plugin: 'dagong-meow',
  component: 'Underlay',
  requestId: 'site:underlay',
  props: { columns: 160, rows: 48, isWorking: false, view: {} },
} as const

test('the weather goes on above a short corner, in a column of the underlay', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  // The room a terminal really gave: 40 columns by 8 rows.
  const corner = await $.ui.mount({ ...CORNER, props: { ...CORNER.props, floatRows: 8, floatColumns: 40 }, surface: 'terminal' })
  expect(await corner.find({ type: 'Client', key: 'pet' })).toBeDefined()
  await corner.unmount()

  const ui = await $.ui.mount({ ...UNDERLAY, surface: 'terminal' })
  const sky = await ui.find({ type: 'Client', key: 'sky' })
  expect(sky).toBeDefined()
  expect(sky?.props).toMatchObject({ props: { weather: 'snow', cols: 30, rows: 48 } })
  await ui.advance(1_000)
  expect(await ui.find({ type: 'Text', text: /[*.]/, in: 'sky' })).toBeDefined()
  await ui.unmount()

  // The sky button on the pet's bottom row spreads it over the whole window, and back.
  const pet = await $.ui.mount({ ...CORNER, surface: 'terminal' })
  await pet.advance(300)
  await pet.pointer({ type: 'down', x: 24, y: 29, button: 'left' })
  await pet.advance(300)
  expect(await pet.find({ type: 'Text', text: /\[v\|-\|x\]/, in: 'pet' })).toBeDefined()
  const wide = await $.ui.mount({ ...UNDERLAY, surface: 'terminal' })
  // The 30-wide desk at home, one column in from the right: the twister keeps out of it.
  expect((await wide.find({ type: 'Client', key: 'sky' }))?.props).toMatchObject({
    props: { cols: 160, rows: 48, keepOut: [{ x: 129, columns: 30 }] },
  })
  await wide.unmount()
  // The desk moved house 50 columns to the left and 10 rows up: the kept-out cells follow it,
  // its bottom 10 rows above the ground (48 rows less screenBottom's 8).
  await pet.post({ desk: { right: 80, columns: 30, below: 10, rows: 11 } })
  const moved = await $.ui.mount({ ...UNDERLAY, surface: 'terminal' })
  expect((await moved.find({ type: 'Client', key: 'sky' }))?.props).toMatchObject({
    props: { bottom: 8, keepOut: [{ x: 79, columns: 30, y: 19, rows: 11 }] },
  })
  await moved.unmount()
  await pet.post({ desk: { right: 30, columns: 30, below: 0, rows: 11 } })
  await pet.pointer({ type: 'down', x: 23, y: 29, button: 'left' })
  await pet.advance(300)
  await pet.unmount()
  const narrow = await $.ui.mount({ ...UNDERLAY, surface: 'terminal' })
  expect((await narrow.find({ type: 'Client', key: 'sky' }))?.props).toMatchObject({ props: { cols: 30 } })
  await narrow.unmount()

  await $.command.run({ command: 'meow', args: 'close', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })
  const closed = await $.ui.mount({ ...UNDERLAY, surface: 'terminal' })
  expect(await closed.find({ type: 'Client', key: 'sky' })).toBeUndefined()
  await closed.unmount()
})

test('petPlace screen: the pet roams the underlay, the corner keeps a clickable strip', { options: { petPlace: 'screen' } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const corner = await $.ui.mount({ ...CORNER, props: { ...CORNER.props, floatRows: 8, floatColumns: 40 }, surface: 'terminal' })
  expect(await corner.find({ type: 'Client', key: 'pet' })).toBeUndefined()
  expect(await corner.find({ type: 'Client', key: 'strip' })).toBeDefined()
  expect(await corner.find({ type: 'Text', text: /ctx 25%.*\[\^\|-\|x\]/, in: 'strip' })).toBeDefined()

  const screen = await $.ui.mount({ ...UNDERLAY, surface: 'terminal' })
  const sky = await screen.find({ type: 'Client', key: 'sky' })
  expect(sky?.props).toMatchObject({ props: { cols: 160, rows: 48, area: 'column', pet: { species: 'cat', pings: 0 } } })
  // The strip keeps out only its own row, just above the prompt: the column over it stays open to a twister.
  expect(sky?.props).toMatchObject({ props: { keepOut: [{ x: 129, columns: 30, y: 39, rows: 1 }] } })
  await screen.advance(1_000)
  expect(await screen.find({ type: 'Text', text: /\/\\_\/\\/, in: 'sky' })).toBeDefined()

  // A click on the strip, off the buttons, pets the pet out on the screen.
  await corner.pointer({ type: 'down', x: 2, y: 0, button: 'left' })
  await screen.advance(300)
  expect(await screen.find({ type: 'Text', text: /purr~/, in: 'sky' })).toBeDefined()

  // Folded: the strip turns into the chip, the pet leaves the screen, the sky stays.
  await corner.pointer({ type: 'down', x: 25, y: 0, button: 'left' })
  await screen.advance(300)
  expect(await corner.find({ type: 'Client', key: 'chip' })).toBeDefined()
  expect((await screen.find({ type: 'Client', key: 'sky' }))?.props).toMatchObject({ props: { cols: 30 } })
  await screen.unmount()
  await corner.unmount()
  await $.command.run({ command: 'meow', args: 'show', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })
})

test('a wandering pet keeps to the right edge above the prompt, and moves on now and then', () => {
  let w = startWander(160, 48, 30, 11)
  const seen = new Set<string>()
  const rnd = seeded(4)
  const ys = new Set<number>()
  for (let i = 0; i < 3_000; i++) {
    w = stepWander(w, 160, 48, 30, 11, rnd)
    seen.add(w.phase)
    ys.add(Math.round(w.at.y))
    expect(w.at.x).toBeGreaterThanOrEqual(160 - 30 - 2 - 2)
    expect(w.at.x + 30).toBeLessThanOrEqual(160)
    expect(w.at.y).toBeGreaterThanOrEqual(0)
    expect(w.at.y + 11).toBeLessThanOrEqual(48 - PROMPT_ROWS)
  }
  expect(seen).toEqual(new Set(['sit', 'pack', 'walk', 'unpack']))
  expect(ys.size).toBeGreaterThan(5)
})

test('while a turn runs the wandering pet goes home and stays, then waits a bit before going out', () => {
  const home = wanderHome(160, 48, 30, 11)
  const rnd = seeded(8)
  let w = startWander(160, 48, 30, 11)
  // Out and about, idle.
  while (w.phase !== 'sit' || (w.at.x === home.x && w.at.y === home.y)) w = stepWander(w, 160, 48, 30, 11, rnd)
  // A turn starts: back home, and nowhere else for the whole turn.
  for (let i = 0; i < 400; i++) w = stepWander(w, 160, 48, 30, 11, rnd, true)
  expect(w.phase).toBe('sit')
  expect(w.at).toEqual(home)
  for (let i = 0; i < 400; i++) {
    w = stepWander(w, 160, 48, 30, 11, rnd, true)
    expect(w.at).toEqual(home)
  }
  // The turn ends: still home for a while.
  for (let i = 0; i < 60; i++) w = stepWander(w, 160, 48, 30, 11, rnd)
  expect(w.at).toEqual(home)
  expect(w.phase).toBe('sit')
})

test('a speech bubble still shows in an 8-row corner', () => {
  const p: PetProps = { mode: 'pet', species: 'cat', mood: 'error', weather: 'clear', isHeavy: false, isNight: false, left: 0, right: 0, ctx: 1, turns: 1, fiveHour: null, week: null, isWide: false, isRoaming: true, cols: 36, rows: 8 }
  const c = composePet(p, { t: 1, left: 0, right: 0, moodT: 0, petT: 0 }, 36, 8)
  const top = c.ch.slice(0, 36).join('')
  expect(top).toMatch(/<.+>/)
})

test('the tall sky falls through a column and a whole window', () => {
  for (const [w, h] of [[30, 48], [160, 48]] as const) {
    for (const weather of ['clear', 'cloudy', 'fog', 'rain', 'snow', 'storm'] as const) {
      const rnd = seeded(5)
      let sky = initSky(weather, true, w, h, rnd)
      for (let t = 0; t < 80; t += 2) {
        const c = canvas(w, h)
        sky = stepSky(sky, c, t, rnd)
        drawSky(c, sky, t, t > 40)
        expect(c.ch.length).toBe(w * h)
        expect(c.ch.every(ch => ch.length === 1)).toBe(true)
      }
    }
  }
})

test('a storm blows wind, debris and a twister that rain never draws', () => {
  const [w, h] = [50, 20]
  const seen = (weather: 'rain' | 'storm') => {
    const rnd = seeded(11)
    let sky = initSky(weather, false, w, h, rnd)
    const chars = new Set<string>()
    for (let t = 0; t < 160; t++) {
      const c = canvas(w, h)
      sky = stepSky(sky, c, t, rnd)
      drawSky(c, sky, t, false)
      for (const ch of c.ch) chars.add(ch)
    }
    return chars
  }
  const rain = seen('rain')
  const storm = seen('storm')
  for (const ch of ['~', '_', '(', '|']) {
    expect(rain.has(ch)).toBe(false)
    expect(storm.has(ch)).toBe(true)
  }
  // Over the whole screen a twister touches down on the prompt's top, not the hidden last rows,
  // or hangs in the air with no dust; the funnel never reaches below the ground.
  const [tw, th, ground] = [60, 40, 32]
  const rnd = seeded(11)
  let sky = initSky('storm', false, tw, th, rnd)
  const dustRows = new Set<number>()
  const feet = new Set<number>()
  for (let t = 0; t < 3000; t++) {
    const c = canvas(tw, th)
    sky = stepSky(sky, c, t, rnd, ground)
    drawSky(c, sky, t, false, ground)
    c.ch.forEach((ch, i) => ch === ':' && dustRows.add(Math.floor(i / tw)))
    const twister = sky.parts.find(p => p.ch === 'T' && p.vy > 0)
    if (twister) feet.add(twister.y)
  }
  expect([...dustRows]).toEqual([ground - 1])
  expect(feet.has(ground)).toBe(true)
  expect([...feet].some(y => y < ground)).toBe(true)
  expect(Math.max(...feet)).toBeLessThanOrEqual(ground)
  expect(gustOf(0)).toBe(0)
  for (let t = 0; t < 300; t++) expect(gustOf(t)).toBeGreaterThanOrEqual(0)
  expect(Math.max(...Array.from({ length: 300 }, (_, t) => gustOf(t)))).toBeGreaterThan(0.9)
})

test('a twister stands clear of the desk, a kept-out float and a walking pet', () => {
  const [w, h, ground] = [100, 40, 32]
  const keepOut = [{ x: 0, columns: 12 }]
  const spots = new Set<string>()
  // Two boxes overlap when both their columns and their rows do.
  const overlaps = (a: number[], b: number[]) => a[0]! <= b[1]! && b[0]! <= a[1]! && a[2]! <= b[3]! && b[2]! <= a[3]!
  for (const seed of [1, 2, 3]) {
    const rnd = seeded(seed)
    let sky = initSky('storm', false, w, h, rnd)
    for (let t = 0; t < 1000; t++) {
      // A 30-wide desk at home on the right; a 14-wide pet walks right to left along the ground, and back.
      const petX = Math.round(Math.abs(((t * 0.5) % 160) - 80))
      const c = canvas(w, h)
      for (let y = ground - 8; y < ground; y++) {
        for (let x = 70; x < 100; x++) put(c, x, y, '#')
        for (let x = petX; x < petX + 14; x++) put(c, x, y, '@')
      }
      sky = stepSky(sky, c, t, rnd, ground, keepOut)
      const twister = sky.parts.find(p => p.ch === 'T')
      if (!twister || twister.vy === 0) continue
      // [left, right, top, bottom], inclusive: its widest row, its rope's sway of one, its rows (vy).
      const reach = Math.round((twister.vy - 1) * 0.6) + 1
      const funnel = [Math.floor(twister.x) - reach, Math.floor(twister.x) + reach, twister.y - twister.vy, twister.y - 1]
      spots.add(`${Math.floor(twister.x / 10)},${Math.floor(twister.y / 8)}`)
      expect(funnel[0]).toBeGreaterThanOrEqual(12)
      expect(overlaps(funnel, [70, 99, ground - 8, ground - 1])).toBe(false)
      expect(overlaps(funnel, [petX, petX + 13, ground - 8, ground - 1])).toBe(false)
    }
  }
  // It stood, at more than one spot across the sky and up and down it.
  expect(spots.size).toBeGreaterThan(3)
  expect(new Set([...spots].map(s => s.split(',')[1])).size).toBeGreaterThan(1)
})

test('a paper stack stands on a full sheet, its short sheets scattered, not every other row', () => {
  const isFull = (s: string) => !s.startsWith(' ') && !s.endsWith(' ')
  // The desk's two stacks: seed 7 on the left, 13 on the right.
  for (const seed of [7, 13]) {
    const pile = Array.from({ length: 16 }, (_, i) => sheetOf(SHEETS_5, i, seed))
    expect(isFull(pile[0]!)).toBe(true)
    expect(pile.some(s => !isFull(s))).toBe(true)
    const turns = pile.slice(1).map(s => (isFull(s) ? 'W' : 'n')).join('')
    expect(turns).not.toMatch(/^(Wn)+W?$|^(nW)+n?$/)
  }
})

test('the corner desk stacks its paper the same way: each stack on a full sheet', () => {
  const p: PetProps = { mode: 'pet', species: 'cat', mood: 'code', weather: 'clear', isHeavy: false, isNight: false, left: 1, right: 1, ctx: 50, turns: 9, fiveHour: null, week: null, isWide: false, isRoaming: true, cols: 30, rows: 11 }
  const [w, h] = [30, 11]
  const c = composePet(p, { t: 0, left: 1, right: 1, moodT: 0, petT: 0 }, w, h)
  // The stacks stand on the row above the desk's edge: the left at column 0, the right 5 in from the edge.
  const row = c.ch.slice((h - 3) * w, (h - 2) * w).join('')
  for (const sheet of [row.slice(0, 5), row.slice(w - 5)]) {
    expect(sheet.startsWith(' ') || sheet.endsWith(' ')).toBe(false)
  }
})

test('in a column of sky, a twister comes down inside the column, over the strip', () => {
  // petPlace screen, skyArea column: a 160x48 sky shown only in the 30 columns over the pet's home.
  const [w, h, ground, home] = [160, 48, 40, 128]
  const strip = [{ x: 129, columns: 30, y: ground - 1, rows: 1 }]
  const rnd = seeded(7)
  let sky = initSky('storm', false, w, h, rnd)
  let stood = 0
  let isInside = true
  for (let t = 0; t < 500; t++) {
    const c = canvas(w, h)
    mask(c, [
      { x: 0, y: 0, columns: home, rows: h },
      { x: home + 30, y: 0, columns: w, rows: h },
    ])
    sky = stepSky(sky, c, t, rnd, ground, strip)
    const twister = sky.parts.find(q => q.ch === 'T' && q.vy > 0)
    if (!twister) continue
    stood += 1
    const reach = Math.round((twister.vy - 1) * 0.6) + 1
    if (Math.floor(twister.x) - reach < home || Math.floor(twister.x) + reach >= home + 30) isInside = false
    // Off the strip's row: it hangs above it.
    if (twister.y > ground - 1) isInside = false
  }
  expect(stood).toBeGreaterThan(0)
  expect(isInside).toBe(true)
})

test('the /meow pane gets a twister too, beside its desk and level with it', () => {
  // The pane outside the fullscreen layout: as wide as the terminal, 16 rows inline.
  for (const w of [60, 80, 120]) {
    const h = 16
    const p: PaneProps = { ...PANE_PET, mood: 'code', weather: 'storm', cols: w, rows: h }
    const rnd = seeded(w)
    let sky = initSky('storm', false, w, h, rnd)
    let stood = 0
    let isClear = true
    for (let t = 0; t < 800; t++) {
      const desk = composePane(p, { t, left: 0.5, right: 0.5, moodT: 0, petT: 0 }, w, h)
      sky = stepSky(sky, desk, t, rnd, paneGround(h))
      const twister = sky.parts.find(q => q.ch === 'T' && q.vy > 0)
      if (!twister) continue
      stood += 1
      // Clear of the desk: every cell of its box (with the rope's sway) was blank in the scene.
      const reach = Math.round((twister.vy - 1) * 0.6) + 1
      for (let y = twister.y - twister.vy; y < twister.y; y++) {
        for (let x = Math.floor(twister.x) - reach; x <= Math.floor(twister.x) + reach; x++) {
          if (desk.st[y * w + x] !== 0) isClear = false
        }
      }
    }
    expect(stood).toBeGreaterThan(0)
    expect(isClear).toBe(true)
  }
})

const run = (r: Roam, beneath: readonly Shape[], frames: number, rw = 60, rh = 10, pw = 30, ph = 8) => {
  let now = r
  const seen = new Set<string>()
  for (let i = 0; i < frames; i++) {
    now = stepRoam(now, beneath, rw, rh, pw, ph, true)
    seen.add(now.phase)
  }
  return { now, seen }
}

test('covered by text, the pet packs, walks to the clear side and unpacks there', () => {
  // Text over the right half of a 60x10 room: home (30,2) is covered, the left is clear.
  const text: Shape[] = [{ x: 30, y: 0, columns: 30, rows: 10, kind: 'conversation' }]
  const { now, seen } = run(startRoam(60, 10, 30, 8), text, 200)
  expect([...seen]).toEqual(expect.arrayContaining(['sit', 'pack', 'walk', 'unpack']))
  expect(now.phase).toBe('sit')
  expect(now.at).toEqual({ x: 0, y: 2 })

  // Home clear again for a while: it walks back.
  const back = run(now, [], 600)
  expect(back.now.phase).toBe('sit')
  expect(back.now.at).toEqual(homeOf(60, 10, 30, 8))
})

test('the pet stays put for a moment of text, for no better spot, and with roaming off', () => {
  const home = startRoam(60, 10, 30, 8)
  const text: Shape[] = [{ x: 0, y: 0, columns: 60, rows: 10, kind: 'conversation' }]
  // Covered everywhere: nowhere better to go.
  expect(run(home, text, 200).seen).toEqual(new Set(['sit']))
  // A blip of text, shorter than the notice.
  const blip = run(home, [{ x: 30, y: 2, columns: 30, rows: 8, kind: 'conversation' }], 10)
  expect(blip.now.phase).toBe('sit')
  // Roaming off.
  let off = home
  for (let i = 0; i < 200; i++) off = stepRoam(off, [{ x: 30, y: 0, columns: 30, rows: 10, kind: 'conversation' }], 60, 10, 30, 8, false)
  expect(off.at).toEqual(homeOf(60, 10, 30, 8))
  expect(off.phase).toBe('sit')
})

test('covered from below by highlight bars, it moves up to the clear rows', () => {
  // A 40x20 room, the desk 30x8 at home (10,12); bars over the bottom ten rows.
  const bars: Shape[] = [{ x: 0, y: 10, columns: 40, rows: 10, kind: 'conversation' }]
  const { now, seen } = run(startRoam(40, 20, 30, 8), bars, 300, 40, 20, 30, 8)
  expect(seen.has('walk')).toBe(true)
  expect(now.phase).toBe('sit')
  expect(now.at.x).toBe(10)
  expect(now.at.y).toBeLessThanOrEqual(2)
})

test('bars streaming past, now here and now gone, do not move it', () => {
  // A bar scrolls up through the whole room again and again, as a stream of edits does.
  let r = startRoam(40, 20, 30, 8)
  const phases = new Set<string>()
  for (let i = 0; i < 600; i++) {
    const y = 19 - (i % 20)
    r = stepRoam(r, [{ x: 0, y, columns: 40, rows: 1, kind: 'conversation' }], 40, 20, 30, 8, true)
    phases.add(r.phase)
  }
  expect(phases).toEqual(new Set(['sit']))
})

test('the pet never moves where the float may not paint', () => {
  const shapes: Shape[] = [
    { x: 30, y: 0, columns: 30, rows: 10, kind: 'conversation' },
    { x: 0, y: 0, columns: 20, rows: 10, kind: 'interface' },
  ]
  const { now } = run(startRoam(60, 10, 30, 8), shapes, 300)
  expect(now.phase).toBe('sit')
  expect(now.at.x).toBeGreaterThanOrEqual(20)
  expect(PACK_FRAMES).toBeGreaterThan(5)
})

test('wttr.in codes fold into the six skies', () => {
  expect(skyOfCode(113).kind).toBe('clear')
  expect(skyOfCode(122).kind).toBe('cloudy')
  expect(skyOfCode(248).kind).toBe('fog')
  expect(skyOfCode(296).kind).toBe('rain')
  expect(skyOfCode(338)).toEqual({ kind: 'snow', isHeavy: true })
  expect(skyOfCode(389)).toEqual({ kind: 'storm', isHeavy: true })
})

for (const [mode, w, h] of [['pane', 44, 24], ['pane', 24, 12], ['pane', 100, 30], ['mini', 16, 3]] as const) test(`every mood and sky draws inside a ${mode} ${w}x${h} box`, () => {
  const moods = ['coffee', 'think', 'code', 'read', 'error', 'ask', 'done', 'sleep'] as const
  const skies = ['clear', 'cloudy', 'fog', 'rain', 'snow', 'storm'] as const
  {
    for (const mood of moods) {
      for (const weather of skies) {
        const rnd = seeded(3)
        let sky = initSky(weather, true, w, h, rnd)
        for (let t = 0; t < 60; t++) {
          const c =
            mode === 'pane'
              ? composePane({ ...PANE_PET, mood, weather, isHeavy: true, isNight: true, left: 1, cols: w, rows: h }, { t, left: 1, right: 0.5, moodT: 0, petT: 0 }, w, h)
              : composeScene({ mode, mood, weather, isHeavy: true, isNight: true, left: 1, right: 0.5, cols: w, rows: h }, t, 1, 0.5, w, h)
          const ground = mode === 'pane' ? paneGround(h) : h
          sky = stepSky(sky, c, t, rnd, ground)
          drawSky(c, sky, t, true, ground)
          expect(c.ch.length).toBe(w * h)
          expect(c.ch.every(ch => ch.length === 1)).toBe(true)
        }
      }
    }
  }
})

test('the /meow pane centres the corner desk, at the corner size, meters alone on its last row', () => {
  const [w, h] = [80, 30]
  const c = composePane({ ...PANE_PET, cols: w, rows: h }, { t: 5, left: 0.5, right: 0.5, moodT: -100, petT: 0 }, w, h)
  const row = (y: number) => c.ch.slice(y * w, (y + 1) * w).join('')
  // The desk's edge: 36 columns, centred, on the row above the meters; the turns (3) on it under the right stack.
  expect(row(h - 2)).toBe(' '.repeat(22) + '═'.repeat(33) + '3' + '═'.repeat(2) + ' '.repeat(22))
  expect(row(h - 1).trim()).toBe('ctx 25% 5h -- wk --')
  // The cat's head stands above the laptop, in the middle.
  expect(row(h - 7)).toContain('/\\_/\\')
  // Nothing above the desk's room: it is all sky.
  expect(row(0).trim()).toBe('')
})

for (const [w, h] of [[26, 9], [22, 8], [36, 8], [30, 16], [36, 22], [30, 60]] as const) for (const species of ['cat', 'owl', 'robot', 'human'] as const) {
  test(`every ${species} mood and sky draws inside a ${w}x${h} corner`, () => {
    const moods = ['coffee', 'think', 'code', 'read', 'error', 'ask', 'done', 'sleep'] as const
    const skies = ['clear', 'cloudy', 'fog', 'rain', 'snow', 'storm'] as const
    {
      for (const mood of moods) {
        for (const weather of skies) {
          const p: PetProps = { mode: 'pet', species, mood, weather, isHeavy: true, isNight: false, left: 1, right: 0, ctx: 100, turns: 123, fiveHour: 99.5, week: null, isWide: species === 'owl', isRoaming: true, cols: w, rows: h }
          const rnd = seeded(9)
          let sky = initSky(weather, true, w, h, rnd, 1.4)
          for (let t = 0; t < 120; t += 4) {
            const pack = (t % 20) / 19
            const c = composePet(p, { t, left: 1, right: 0, moodT: 0, petT: t > 60 ? 61 : 0, pack }, w, h)
            const walker = composeWalker(p, t, t % 8 < 4 ? 1 : -1, w, h, t % 30)
            expect(walker.ch.every(ch => ch.length === 1)).toBe(true)
            sky = stepSky(sky, c, t, rnd)
            drawSky(c, sky, t, false)
            expect(c.ch.length).toBe(w * h)
            expect(c.ch.every(ch => ch.length === 1)).toBe(true)
          }
        }
      }
    }
  })
}
