// The tall sky: weather over the window's blank cells, drawn in the underlay
// beneath the whole interface. The engine shows it only where nothing else
// is drawn, so the transcript's text always wins. No pointer reaches it.
//
// With `pet` (the petPlace setting's `screen`), the pet lives here too,
// wandering the screen (wander.ts). The weather stays where it is: a column
// over the pet's home, which it walks into and out of.

import type { ClientModule } from 'claude-code'

import type { SkyArea, WeatherKind } from '../types'
import { canvas, drawSky, initSky, mask, stepSky, toRuns, type Canvas, type Sky, type Span } from './art'
import { blit, composePet, composeWalker, type PetProps } from './pet'
import { packedness } from './roam'
import { PROMPT_ROWS, startWander, stepWander, wanderHome, type Wander } from './wander'

export type SkyProps = {
  weather: WeatherKind
  isHeavy: boolean
  isNight: boolean
  cols: number
  rows: number
  density: number
  /** Where the weather falls in this region; with a pet, `column` is the strip over it. */
  area?: SkyArea
  /** The wandering pet; its `cols` and `rows` are its desk's. */
  pet?: PetProps & { pings: number }
  /** A turn is running: the pet stays home, out of the way. */
  isWorking?: boolean
  /** Rows kept clear at the bottom of the screen, for the prompt and what stacks on it. */
  bottom?: number
  /** Columns of this region a corner float covers (the desk, chip or strip): no twister there. */
  keepOut?: Span[]
}

/** Where a twister stands: on the prompt's top, since the prompt hides the last rows. */
const groundOf = (p: SkyProps, rows: number) => rows - (p.bottom ?? PROMPT_ROWS)

type State = { t: number; sky: Sky; wander: Wander | null; petT: number; pings: number; moodT: number; mood: string }

const FRAME_MS = 110
/** Without the window's focus, one frame in this many: about 3 a second. */
const UNFOCUSED_EVERY = 3

const latest = new WeakMap<object, { props: SkyProps; state: State }>()

const freshSky = (p: SkyProps, cols: number, rows: number) =>
  initSky(p.weather, p.isHeavy, cols, rows, Math.random, p.density)

const SAY_PACK = 'off for a walk'
const SAY_UNPACK = 'nice spot!'

/** The pet as it stands now, without its bottom row: the corner keeps the meters. */
const drawPet = (c: Canvas, pet: PetProps, s: State, w: Wander) => {
  const pw = pet.cols
  const ph = pet.rows
  const x = Math.round(w.at.x)
  const y = Math.round(w.at.y)
  if (w.phase === 'walk') {
    blit(c, composeWalker(pet, s.t, w.to.x >= w.at.x ? 1 : -1, pw, ph, w.phaseT), x, y, ph - 1)
    return
  }
  const say = w.phase === 'pack' ? SAY_PACK : w.phase === 'unpack' ? SAY_UNPACK : undefined
  const anim = { t: s.t, left: pet.left, right: pet.right, moodT: s.moodT, petT: s.petT, pack: packedness(w), say }
  blit(c, composePet(pet, anim, pw, ph), x, y, ph - 1)
}

const sceneOf = (p: SkyProps, s: State, cols: number, rows: number) => {
  const c = canvas(cols, rows)
  if (p.pet && s.wander) drawPet(c, p.pet, s, s.wander)
  return c
}

/**
 * A column of sky over the pet's home, the screen's full height: the rest is
 * masked. It never moves. The step masks it too, so a twister looks for its
 * spot inside the column, where it shows, not across the hidden window.
 */
const maskColumn = (c: Canvas, p: SkyProps, cols: number, rows: number) => {
  if ((p.area ?? 'window') !== 'column' || !p.pet) return c
  const x = wanderHome(cols, rows, p.pet.cols, p.pet.rows, p.bottom).x
  mask(c, [
    { x: 0, y: 0, columns: x, rows },
    { x: x + p.pet.cols, y: 0, columns: cols, rows },
  ])
  return c
}

const TallSky: ClientModule<SkyProps, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  const cols = Math.max(1, surface.columns || props.cols)
  const rows = Math.max(1, surface.rows || props.rows)

  let state = surface.state
  if (state === undefined) {
    const pet = props.pet
    state = {
      t: 0,
      sky: freshSky(props, cols, rows),
      wander: pet ? startWander(cols, rows, pet.cols, pet.rows, props.bottom) : null,
      petT: 0,
      pings: pet?.pings ?? 0,
      moodT: 0,
      mood: pet?.mood ?? '',
    }
    surface.setState(state)
    let ticks = 0
    surface.every(FRAME_MS, () => {
      const now = latest.get(surface)
      ticks += 1
      if (!now || surface.isMotionReduced) return
      // Unfocused (another window has the focus): slower, not stopped, so the sky beside it still falls.
      if (!surface.isWindowFocused && ticks % UNFOCUSED_EVERY !== 0) return
      const w = Math.max(1, surface.columns || now.props.cols)
      const h = Math.max(1, surface.rows || now.props.rows)
      const s = now.state
      const p = now.props
      const t = s.t + 1
      const wander = p.pet ? stepWander(s.wander ?? startWander(w, h, p.pet.cols, p.pet.rows, p.bottom), w, h, p.pet.cols, p.pet.rows, Math.random, p.isWorking === true, p.bottom) : null
      const mood = p.pet?.mood ?? ''
      const base = { ...s, t, wander, mood, moodT: mood === s.mood ? s.moodT : t }
      const isNew = s.sky.kind !== p.weather || s.sky.isHeavy !== p.isHeavy || s.sky.w !== w || s.sky.h !== h
      const moved = { ...base, sky: isNew ? freshSky(p, w, h) : stepSky(s.sky, maskColumn(sceneOf(p, base, w, h), p, w, h), t, Math.random, groundOf(p, h), p.keepOut) }
      latest.set(surface, { props: p, state: moved })
      surface.setState(moved)
    })
  }
  // A click on the corner's strip pets it, wherever it is.
  if (props.pet && props.pet.pings !== state.pings) {
    state = { ...state, pings: props.pet.pings, petT: Math.max(1, state.t) }
    surface.setState(state)
  }
  latest.set(surface, { props, state })

  const c = sceneOf(props, state, cols, rows)
  const area = props.area ?? 'window'
  if (area !== 'off' && state.sky.w === cols && state.sky.h === rows) {
    maskColumn(c, props, cols, rows)
    drawSky(c, state.sky, state.t, props.isNight, groundOf(props, rows))
  }

  return (
    <Box flexDirection="column" width={cols} height={rows}>
      {toRuns(c).map(runs => (
        <Text wrap="truncate">
          {runs.map(run =>
            run.style === 'dim' ? (
              <Text dimColor>{run.text}</Text>
            ) : run.style === 'bold' ? (
              <Text bold>{run.text}</Text>
            ) : (
              run.text
            ),
          )}
        </Text>
      ))}
    </Box>
  )
}

export default TallSky
