import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { DeskPlace, DeskView, Mood, Shown, SkyArea, Species, Weather, WeatherKind } from '../types'
import { MOOD_WORDS, WEATHER_KINDS, isWeatherKind, skyOfCode, stillFrame, type SceneProps, type Span } from './art'
import { chipText, paneStillFrame, type ChipProps, type PaneProps, type PetProps } from './pet'
import type { SkyProps } from './sky'

const PANE = 'desk'
const TITLE = 'Desk'

const view = atom(
  { plugin: 'dagong-meow', key: 'view' } as const,
  { mood: 'coffee', turns: 0, ctx: null, fiveHour: null, week: null } as DeskView,
  { shape: 'view-2' },
)
const weather = atom({ plugin: 'dagong-meow', key: 'weather' } as const, null as Weather | null, {
  shape: 'weather-1',
})
const override = atom({ plugin: 'dagong-meow', key: 'override' } as const, null as WeatherKind | null)
const species = atom({ plugin: 'dagong-meow', key: 'species' } as const, null as Species | null)
const shown = atom({ plugin: 'dagong-meow', key: 'shown' } as const, 'pet' as Shown)
const skyChoice = atom({ plugin: 'dagong-meow', key: 'skyArea' } as const, null as SkyArea | null)
const petPings = atom({ plugin: 'dagong-meow', key: 'petPings' } as const, 0)
const deskAt = atom({ plugin: 'dagong-meow', key: 'desk' } as const, null as DeskPlace | null)

const SPECIES: readonly Species[] = ['cat', 'owl', 'robot', 'human']
const isSpecies = (s: string): s is Species => (SPECIES as readonly string[]).includes(s)

/** The pet's corner by the size setting: columns and rows above the prompt, at most. */
const PET_SIZES = { small: [26, 9], tall: [30, 16], huge: [36, 22], sky: [30, 60] } as const
type PetSize = keyof typeof PET_SIZES
const isPetSize = (s: string): s is PetSize => s in PET_SIZES
/** Roaming, the desk keeps its own height (its bubble included): the rest of the room is for moving up and down. */
const ROAM_ROWS = 11

/** Where the tall sky falls, in the underlay: a column over the pet, the whole window, or nowhere. */
const SKY_AREAS: readonly SkyArea[] = ['column', 'window', 'off']
const isSkyArea = (s: string): s is SkyArea => (SKY_AREAS as readonly string[]).includes(s)

const ERROR_MS = 6_000
const DONE_MS = 3_000
const SLEEP_MS = 10 * 60_000
const WEATHER_EVERY_MS = 30 * 60_000
const FULL_TURNS = 40
/** A cache this fresh is used as is; a little under the refresh period, so a timer firing a few ms early still fetches. */
const WEATHER_FRESH_MS = WEATHER_EVERY_MS - 60_000
const STORE_KEY = 'weather-cache'
/** Set by the close button, across sessions, until /meow show. */
const CLOSED_KEY = 'closed'
/** The sky button's choice, across sessions. */
const SKY_KEY = 'sky-area'

/** The room the corner last had above the prompt, for /meow size. */
const room = { cols: 0, rows: 0, drawn: '', window: '' }

type $ = EngineInterface

/** The plugin's settings, read once per load. */
const config = { location: '', pinned: 'auto', showPet: true, autoOpen: false, species: 'cat' as Species, size: 'sky' as PetSize, skyArea: 'column' as SkyArea, roam: true, petPlace: 'corner' as 'corner' | 'screen', screenBottom: 8 }

/**
 * What the mood is made of. Module state: a reload starts it over, which
 * costs at most a few seconds of a wrong face.
 */
const desk = {
  status: 'idle' as 'busy' | 'waiting' | 'idle',
  activity: 'think' as Mood,
  errorUntil: 0,
  doneUntil: 0,
  idleSince: Date.now(),
  running: 0,
}

const toolMood = (tool: string): Mood => {
  if (/^(Edit|MultiEdit|Write|NotebookEdit|Bash|PowerShell)$/.test(tool)) return 'code'
  if (/^(Read|Grep|Glob|LS|WebFetch|WebSearch|LSP)$/.test(tool) || tool.startsWith('mcp__')) return 'read'
  return 'think'
}

/** "2026-12-08 09:15 PM" from wttr.in, to whether it is dark there. */
const isNightAt = (obs: string | undefined, fallbackHour: number) => {
  const m = obs?.match(/(\d{1,2}):\d{2}\s*(AM|PM)/i)
  let hour = fallbackHour
  if (m?.[1] && m[2]) hour = (Number(m[1]) % 12) + (m[2].toUpperCase() === 'PM' ? 12 : 0)
  return hour < 6 || hour >= 19
}

async function refresh($: $) {
  const now = await $.clock.now()
  let mood: Mood
  if (desk.status === 'waiting') mood = 'ask'
  else if (now < desk.errorUntil) mood = 'error'
  else if (desk.status === 'busy') mood = desk.activity
  else if (now < desk.doneUntil) mood = 'done'
  else if (now - desk.idleSince >= SLEEP_MS) mood = 'sleep'
  else mood = 'coffee'
  await update($, view, v => (v.mood === mood ? v : { ...v, mood }))
}

/** Looks again once a timed face (oops, done, dozing) is due to change. */
function refreshLater($: $, ms: number) {
  $.clock.after(ms + 50, () => {
    void refresh($).catch(() => {})
  })
}

/**
 * The next rate-limit reset. The engine drops a window's figure when it
 * resets but raises no event, so without this the old figure stays drawn
 * until the next response.
 */
const reset = { at: 0, timer: null as Timer | null }

async function measure($: $) {
  const usage = await $.session.usage()
  const ctx = usage.context.percent ?? null
  const used = (kind: string) => usage.rateLimits.find(r => r.kind === kind)?.percentUsed ?? null
  const fiveHour = used('five_hour')
  const week = used('seven_day')
  await update($, view, v =>
    v.ctx === ctx && v.fiveHour === fiveHour && v.week === week ? v : { ...v, ctx, fiveHour, week },
  )
  const now = await $.clock.now()
  const due = Math.min(...usage.rateLimits.map(r => Date.parse(r.resetsAt ?? '')).filter(t => t > now))
  if (Number.isFinite(due) && due !== reset.at) {
    reset.timer?.cancel()
    reset.at = due
    reset.timer = $.clock.after(due - now + 1_000, () => {
      reset.at = 0
      void measure($).catch(() => {})
    })
  }
}

type WttrReply = {
  current_condition?: { weatherCode?: string; temp_C?: string; localObsDateTime?: string }[]
  nearest_area?: { areaName?: { value?: string }[] }[]
}

async function fetchWeather($: $) {
  if (config.pinned !== 'auto') return
  const now = await $.clock.now()
  const cached = (await $.store.get(STORE_KEY)) as { weather: Weather; location: string } | undefined
  if (cached && cached.location === config.location && now - cached.weather.at < WEATHER_FRESH_MS) {
    await update($, weather, () => cached.weather)
    return
  }
  const url = `https://wttr.in/${encodeURIComponent(config.location)}?format=j1`
  const res = await $.http.fetch(url, { timeoutMs: 15_000 })
  if (!res.ok) return
  const data = JSON.parse(res.text) as WttrReply
  const cc = data.current_condition?.[0]
  if (!cc) return
  const temp = Number(cc.temp_C)
  const found: Weather = {
    ...skyOfCode(Number(cc.weatherCode)),
    isNight: isNightAt(cc.localObsDateTime, new Date(now).getHours()),
    tempC: Number.isFinite(temp) ? temp : undefined,
    place: data.nearest_area?.[0]?.areaName?.[0]?.value,
    at: now,
  }
  await update($, weather, () => found)
  await $.store.set(STORE_KEY, { weather: found, location: config.location })
}

/** What the scene draws now: the setting's pin, then a /meow choice, then the real sky. */
async function sceneOf($: $, mode: SceneProps['mode'], cols: number, rows: number): Promise<SceneProps> {
  const v = await read($, view)
  const real = await read($, weather)
  const chosen = await read($, override)
  const pin = config.pinned
  const kind: WeatherKind = isWeatherKind(pin) ? pin : (chosen ?? real?.kind ?? 'clear')
  const isReal = !isWeatherKind(pin) && chosen === null && real !== null
  return {
    mode,
    mood: v.mood,
    weather: kind,
    isHeavy: isReal && real !== null ? real.isHeavy : false,
    isNight: real?.isNight ?? isNightAt(undefined, new Date(await $.clock.now()).getHours()),
    left: (v.ctx ?? 0) / 100,
    right: Math.min(1, v.turns / FULL_TURNS),
    cols,
    rows,
  }
}

async function petOf($: $, cols: number, rows: number): Promise<PetProps> {
  const s = await sceneOf($, 'full', cols, rows)
  const v = await read($, view)
  return {
    ...s,
    mode: 'pet',
    species: (await read($, species)) ?? config.species,
    ctx: v.ctx,
    turns: v.turns,
    fiveHour: v.fiveHour,
    week: v.week,
    isWide: (await skyAreaOf($)) === 'window',
    isRoaming: config.roam,
  }
}

/** Where the tall sky falls now: the sky button's choice, else the setting. */
async function skyAreaOf($: $): Promise<SkyArea> {
  return (await read($, skyChoice)) ?? config.skyArea
}

/** The sky button: the whole window, or back over the pet. */
async function setSkyArea($: $, to: SkyArea) {
  await update($, skyChoice, () => to)
  // The store is one locked file every session shares: a busy lock only loses the memory for next time.
  await $.store.set(SKY_KEY, to).catch(() => {})
}

async function chipOf($: $): Promise<ChipProps> {
  const s = await sceneOf($, 'full', 1, 1)
  return { mode: 'chip', species: (await read($, species)) ?? config.species, weather: s.weather }
}

/**
 * The cells of the window the corner's float covers: the desk where it last
 * said it stands (home until then), or the one row of the chip or of the
 * roaming pet's strip. Each floats one column in from the right edge, its
 * bottom on the prompt's top, which is taken to be screenBottom rows up as
 * the tall sky's ground is. The underlay cannot see floats, which hide it, so
 * its twister is told to stand clear of them.
 */
async function cornerSpans($: $, columns: number, rows: number): Promise<Span[]> {
  const how = await read($, shown)
  const edge = columns - 1
  const ground = rows - config.screenBottom
  if (how === 'off') return []
  if (how === 'chip') {
    const width = chipText(await chipOf($)).length
    return [{ x: edge - width, columns: width, y: ground - 1, rows: 1 }]
  }
  const pw = Math.min(PET_SIZES[config.size][0], columns - 2)
  if (config.petPlace === 'screen') return [{ x: edge - pw, columns: pw, y: ground - 1, rows: 1 }]
  const desk = await read($, deskAt)
  if (!desk) return [{ x: edge - pw, columns: pw }]
  return [{ x: edge - desk.right, columns: desk.columns, y: ground - desk.below - desk.rows, rows: desk.rows }]
}

/** Spans in window columns, moved into a sky region whose left edge is `left`. */
const spansIn = (spans: readonly Span[], left: number) => spans.map(s => ({ ...s, x: s.x - left }))

const isDeskPlace = (d: unknown): d is DeskPlace =>
  d !== null &&
  typeof d === 'object' &&
  (['right', 'columns', 'below', 'rows'] as const).every(k => Number.isFinite((d as DeskPlace)[k]))

/** Folds the pet, closes it (until /meow show, in every session), or brings it back. */
async function setShown($: $, to: Shown) {
  await update($, shown, () => to)
  await $.store.set(CLOSED_KEY, to === 'off').catch(() => {})
}

async function caption($: $, p: Pick<SceneProps, 'weather'>) {
  const v = await read($, view)
  const real = await read($, weather)
  const isReal = p.weather === real?.kind
  const temp = isReal && real.tempC !== undefined ? ` ${real.tempC}°C` : ''
  const place = isReal && real.place ? ` ${real.place}` : ''
  const ctx = v.ctx === null ? 'ctx -' : `ctx ${v.ctx}%`
  return `${p.weather}${temp}${place} · ${MOOD_WORDS[v.mood]} · ${ctx} · ${v.turns} turns`
}

/**
 * The underlay with the pet roaming the whole screen and the sky over it
 * (petPlace: screen): its Client's props and width, or null for none.
 */
async function screenSky($: $, cols: number, rows: number, isWorking: boolean): Promise<{ p: SkyProps; width: number } | null> {
  room.window = `${cols}x${rows}`
  const area = await skyAreaOf($)
  const how = await read($, shown)
  const pw = Math.min(PET_SIZES[config.size][0], cols - 2)
  const ph = ROAM_ROWS
  const hasPet = how === 'pet' && pw >= 22 && rows >= ph + config.screenBottom + 1
  if (how === 'off' || (!hasPet && area === 'off')) return null
  const s = await sceneOf($, 'full', 1, 1)
  const pet = hasPet ? { ...(await petOf($, pw, ph)), pings: await read($, petPings) } : undefined
  const isColumn = area === 'column'
  // Folded to a chip, no pet: a column of sky stands at home.
  const width = isColumn && !pet ? pw : cols
  const p: SkyProps = {
    weather: s.weather,
    isHeavy: s.isHeavy,
    isNight: s.isNight,
    cols: width,
    rows,
    density: isColumn ? 1.4 : 1,
    area: pet ? area : 'window',
    isWorking,
    bottom: config.screenBottom,
    // Laid out 2 columns in from the right when narrower than the window (the Underlay hook below).
    keepOut: spansIn(await cornerSpans($, cols, rows), width === cols ? 0 : cols - 2 - width),
    // A props key may not hold undefined: no pet, no key.
    ...(pet ? { pet } : {}),
  }
  return { p, width }
}

export const register: Register = (on, options) => {
  config.location = String(options.location ?? '').trim()
  config.pinned = String(options.weather ?? 'auto')
  config.showPet = options.widget !== false
  config.autoOpen = options.autoOpen === true
  const kind = String(options.species ?? 'cat')
  config.species = isSpecies(kind) ? kind : 'cat'
  const size = String(options.size ?? 'sky')
  config.size = isPetSize(size) ? size : 'sky'
  const area = String(options.skyArea ?? 'column')
  config.skyArea = isSkyArea(area) ? area : 'column'
  config.roam = options.roam !== false
  config.petPlace = options.petPlace === 'screen' ? 'screen' : 'corner'
  const bottom = Number(options.screenBottom ?? 8)
  config.screenBottom = Number.isFinite(bottom) ? Math.max(4, Math.min(30, Math.round(bottom))) : 8

  // ------------------------------------------------------------ events

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'meow',
      description:
        'Dagong meow: /meow snow|rain|… sets the sky, /meow auto the real one, /meow cat|owl|robot|human the pet, /meow wide|narrow spreads the weather or not, /meow hide|show|close, /meow size, /meow pane the big view',
      argumentHint: '[auto|snow|rain|storm|fog|cloudy|clear|cat|owl|robot|human|wide|narrow|hide|show|close|size|pane]',
    })
    if ((await $.store.get(CLOSED_KEY)) === true) await update($, shown, () => 'off')
    const kept = await $.store.get(SKY_KEY)
    if (typeof kept === 'string' && isSkyArea(kept)) await update($, skyChoice, () => kept)
    if (config.autoOpen) void $.ui.open({ id: PANE, title: TITLE }).catch(() => {})
    else void $.ui.close({ id: PANE }).catch(() => {})

    desk.idleSince = await $.clock.now()
    void measure($).catch(() => {})
    void fetchWeather($).catch(() => {})
    $.clock.every(WEATHER_EVERY_MS, () => {
      void fetchWeather($).catch(() => {})
    })
    return next(e)
  })

  on('command.run', { command: 'meow' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'pane') {
      await $.ui.open({ id: PANE, title: TITLE })
      return { text: 'Desk pane opened.' }
    }
    if (arg === 'hide' || arg === 'show' || arg === 'close') {
      await setShown($, arg === 'hide' ? 'chip' : arg === 'show' ? 'pet' : 'off')
      return {
        text:
          arg === 'hide'
            ? 'Desk pet folded to a chip in the corner: click it, or /meow show, to unfold.'
            : arg === 'show'
              ? 'Desk pet is back.'
              : 'Desk pet closed, in new sessions too. /meow show brings it back.',
      }
    }
    if (arg === 'wide' || arg === 'narrow') {
      await setSkyArea($, arg === 'wide' ? 'window' : 'column')
      return { text: arg === 'wide' ? 'The weather now fills the whole window.' : 'The weather falls over the pet again.' }
    }
    if (arg === 'size') {
      const [wide, tall] = PET_SIZES[config.size]
      const has = room.drawn === '' ? 'it has not been drawn yet (fullscreen layout only)' : `it is drawn at ${room.drawn}`
      const area = await skyAreaOf($)
      const sky =
        area === 'off'
          ? 'The tall sky is off (setting skyArea).'
          : `The weather falls above it ${area === 'window' ? 'over the whole window' : 'in a column the full height of the window'} (setting skyArea).`
      return {
        text: `Desk pet corner: setting ${config.size} asks for ${wide}x${tall}; ${has}. A floating corner may take ${room.cols} columns x ${room.rows} rows here${room.window ? ` (the window is ${room.window})` : ''}${config.roam ? ', and the pet moves within that room when text covers its desk' : ''}. ${sky}`,
      }
    }
    if (isSpecies(arg)) {
      await update($, species, () => arg)
      return { text: `Your desk pet is now a ${arg}.` }
    }
    if (arg === 'auto') {
      await update($, override, () => null)
      void fetchWeather($).catch(() => {})
    } else if (isWeatherKind(arg)) {
      await update($, override, () => arg)
    } else if (arg !== '') {
      return {
        text: `Unknown choice "${arg}". Skies: auto, ${WEATHER_KINDS.join(', ')}. Pets: ${SPECIES.join(', ')}. Or: wide, narrow, hide, show, close, size, pane.`,
      }
    }
    if (arg === '') {
      await $.ui.open({ id: PANE, title: TITLE })
      return { text: 'Desk pane opened. /meow cat|owl|robot|human picks the pet; /meow snow|rain|… the sky.' }
    }
    const note = isWeatherKind(config.pinned)
      ? ` (the plugin's weather setting pins ${config.pinned}; set it to auto for /meow to change it)`
      : ''
    return { text: `Desk sky: ${arg}.${note}` }
  })

  on('prompt.submit', async ($, e, next) => {
    if (!e.command) {
      desk.activity = 'think'
      await update($, view, v => ({ ...v, turns: v.turns + 1 }))
    }
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    const was = desk.status
    desk.status = e.status
    if (desk.status === 'idle' && was !== 'idle') {
      desk.idleSince = await $.clock.now()
      refreshLater($, SLEEP_MS)
    }
    await refresh($)
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    desk.running += 1
    desk.activity = toolMood(String(e.tool))
    void refresh($).catch(() => {})
    try {
      const ran = await next(e)
      if (ran.deny !== undefined || ran.isError === true) {
        desk.errorUntil = (await $.clock.now()) + ERROR_MS
        refreshLater($, ERROR_MS)
      }
      return ran
    } finally {
      desk.running = Math.max(0, desk.running - 1)
      if (desk.running === 0) desk.activity = 'think'
      await refresh($).catch(() => {})
    }
  }).catch(($, e, next) => next(e))

  // The context fill moves with each model response, not with tool calls:
  // a tool's result is only counted once the next response reports it.
  // Subagents' requests fill their own windows, not the main one.
  on('turn.step', async function* ($, e, next) {
    const step = yield* next(e)
    if (e.agentId === undefined) void measure($).catch(() => {})
    return step
  })

  // The rate-limit windows move between turns too.
  on('session.measure', async ($, e, next) => {
    void measure($).catch(() => {})
    return next(e)
  })

  // The pet's buttons and the folded chip post here.
  on('ui.message', async ($, e, next) => {
    const data = e.data as { action?: unknown; desk?: unknown } | null
    const action = data !== null && typeof data === 'object' ? data.action : undefined
    const desk = data !== null && typeof data === 'object' ? data.desk : undefined
    // Written only when it moved: each write redraws the tall sky.
    if (isDeskPlace(desk)) {
      const { right, columns, below, rows } = desk
      const isSame = (d: DeskPlace) => d.right === right && d.columns === columns && d.below === below && d.rows === rows
      await update($, deskAt, d => (d && isSame(d) ? d : { right, columns, below, rows }))
    }
    if (action === 'pet') await update($, petPings, n => n + 1)
    if (action === 'sky') await setSkyArea($, (await skyAreaOf($)) === 'window' ? 'column' : 'window')
    if (action === 'hide') await setShown($, 'chip')
    if (action === 'show') await setShown($, 'pet')
    if (action === 'close') {
      await setShown($, 'off')
      void $.ui.toast('Desk pet closed. /meow show brings it back.')
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const now = await $.clock.now()
    if (now >= desk.errorUntil) {
      desk.doneUntil = now + DONE_MS
      refreshLater($, DONE_MS)
    }
    void measure($).catch(() => {})
    void refresh($).catch(() => {})
    return next(e)
  })

  // ------------------------------------------------------------ drawing

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const cols = Math.max(16, e.props.bodyColumns)
    const bodyRows = Math.max(6, e.props.scroll.bodyRows - 1)
    const isWidget = e.props.placement === 'widget'
    const rows = isWidget ? 3 : Math.min(bodyRows, e.props.placement === 'inline' ? 16 : 40)
    // The corner's desk, centred under a pane of sky; a widget's 3 rows hold the mini desk alone.
    const p: SceneProps | PaneProps = isWidget
      ? await sceneOf($, 'mini', Math.min(cols, 16), rows)
      : { ...(await petOf($, cols, rows)), mode: 'pane' }
    const words = await caption($, p)

    if (e.surface === 'terminal' || e.surface === 'desktop') {
      const { Box, Text, Client } = $.ui.resolve(e)
      return (
        <Box flexDirection="column">
          <Client key="desk" module="./scene.tsx" props={p} width={p.cols} height={p.rows} />
          {!isWidget && (
            <Text dimColor wrap="truncate">
              {words}
            </Text>
          )}
        </Box>
      )
    }

    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {(p.mode === 'pane' ? paneStillFrame(p, p.cols, p.rows) : stillFrame(p, p.cols, p.rows)).map(runs => (
          <Text wrap="truncate">
            {runs.map(run =>
              run.style === 'dim' ? <Text dimColor>{run.text}</Text> : run.style === 'bold' ? <Text bold>{run.text}</Text> : run.text,
            )}
          </Text>
        ))}
        <Text dimColor wrap="truncate">
          {words}
        </Text>
      </Box>
    )
  })

  // The tall sky: the weather over the window's blank cells, beneath the
  // interface, in a column over the pet or over the whole window.
  on('ui.render', { component: 'Underlay' }, async ($, e, next) => {
    if (!config.showPet || e.surface !== 'terminal') return next(e)
    if (config.petPlace === 'screen') {
      const got = await screenSky($, e.props.columns, e.props.rows, e.props.isWorking || (await read($, view)).mood === 'ask')
      if (!got) return next(e)
      const { Box, Client } = $.ui.resolve(e)
      return (
        <Box width={e.props.columns} height={e.props.rows}>
          <Box position="absolute" top={0} right={got.width === e.props.columns ? 0 : 2} width={got.width} height={e.props.rows}>
            <Client key="sky" module="./sky.tsx" props={got.p} width={got.width} height={e.props.rows} />
          </Box>
        </Box>
      )
    }
    const area = await skyAreaOf($)
    if (area === 'off' || (await read($, shown)) === 'off') return next(e)
    const s = await sceneOf($, 'full', 1, 1)
    const isWindow = area === 'window'
    const cols = isWindow ? e.props.columns : Math.min(PET_SIZES[config.size][0], e.props.columns - 2)
    const rows = e.props.rows
    room.window = `${e.props.columns}x${rows}`
    if (cols < 1 || rows < 1) return next(e)
    const keepOut = spansIn(await cornerSpans($, e.props.columns, rows), isWindow ? 0 : e.props.columns - 1 - cols)
    // The ground the desk's spans are measured from: the prompt's top, screenBottom rows up.
    const p: SkyProps = {
      weather: s.weather,
      isHeavy: s.isHeavy,
      isNight: s.isNight,
      cols,
      rows,
      density: isWindow ? 1 : 1.4,
      bottom: config.screenBottom,
      keepOut,
    }
    const { Box, Client } = $.ui.resolve(e)
    return (
      <Box width={e.props.columns} height={rows}>
        <Box position="absolute" top={0} right={isWindow ? 0 : 1} width={cols} height={rows}>
          <Client key="sky" module="./sky.tsx" props={p} width={cols} height={rows} />
        </Box>
      </Box>
    )
  })

  // The pet: a small window floating in the lower-right corner, just above
  // the prompt. Its cell beside the prompt is 0 wide, so the input keeps
  // every column; blank cells let the transcript show through.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (!config.showPet) return next(e)
    if (e.surface !== 'terminal' && e.surface !== 'desktop') return next(e)
    room.cols = e.props.floatColumns
    room.rows = e.props.floatRows
    const how = await read($, shown)
    if (how === 'off') return next(e)
    const { Box, Client } = $.ui.resolve(e)
    // Roaming the screen: the corner keeps the bottom row alone, the meters and buttons.
    if (how === 'pet' && config.petPlace === 'screen') {
      const width = Math.min(PET_SIZES[config.size][0], e.props.floatColumns - 1)
      if (width < 22 || e.props.floatRows < 1) return next(e)
      room.drawn = `${width}x1 (the pet roams the screen)`
      const strip = await petOf($, width, 1)
      return (
        <Box width={0}>
          <Box position="absolute" anchor="above" right={1} width={width} height={1}>
            <Client key="strip" module="./strip.tsx" props={strip} width={width} height={1} />
          </Box>
        </Box>
      )
    }
    if (how === 'chip') {
      const chip = await chipOf($)
      const width = chipText(chip).length
      if (e.props.floatColumns - 1 < width || e.props.floatRows < 1) return next(e)
      return (
        <Box width={0}>
          <Box position="absolute" anchor="above" right={1} width={width} height={1}>
            <Client key="chip" module="./chip.tsx" props={chip} width={width} height={1} />
          </Box>
        </Box>
      )
    }
    const [wide, tall] = PET_SIZES[config.size]
    const cols = Math.min(wide, e.props.floatColumns - 1)
    const rows = Math.min(config.roam ? Math.min(tall, ROAM_ROWS) : tall, e.props.floatRows)
    if (cols < 22 || rows < 8) return next(e)
    room.drawn = `${cols}x${rows}`
    // Roaming, the Client takes all the room the float has: the desk moves house in it.
    const regionCols = config.roam ? Math.max(cols, e.props.floatColumns - 1) : cols
    const regionRows = config.roam ? Math.max(rows, e.props.floatRows) : rows
    const p = await petOf($, cols, rows)
    const pet = { ...p, roomCols: regionCols, roomRows: regionRows }
    return (
      <Box width={0}>
        <Box position="absolute" anchor="above" right={1} width={regionCols} height={regionRows}>
          <Client key="pet" module="./scene.tsx" props={pet} width={regionCols} height={regionRows} />
        </Box>
      </Box>
    )
  })
}
