// The animated desk: a `Client` surface module, run on the drawing thread
// with its own frame clock, so the falling snow and the typing never cross
// to the hooks module. The hooks module only hands it new props (the mood,
// the weather, how tall the stacks should be).
//
// Three drawings share it: the pet in the corner above the prompt
// (`mode: 'pet'`), the same desk centred in the /meow pane (`pane`), and the
// pane's glance-sized widget (`mini`). The pet's region may be larger than
// its desk: the room it moves house in when text covers it (roam.ts).

import type { ClientModule, ClientSurface } from 'claude-code'

import type { Mood } from '../types'
import { canvas, composeScene, drawSky, initSky, mask, stepSky, toRuns, type Canvas, type SceneProps, type Sky } from './art'
import { blit, buttonAt, composePane, composePet, composeWalker, paneGround, type PaneProps, type PetProps } from './pet'
import { homeOf, packedness, startRoam, stepRoam, type Roam } from './roam'

type Props = SceneProps | PetProps | PaneProps

type State = {
  t: number
  sky: Sky
  /** Stack heights as drawn, easing toward the props' so the paper grows slowly. */
  left: number
  right: number
  mood: Mood
  moodT: number
  petT: number
  roam: Roam
}

const FRAME_MS = 110
/** Without the window's focus, one frame in this many: about 3 a second. */
const UNFOCUSED_EVERY = 3
const GROW_PER_FRAME = 0.012
/** The pet's corner is small: more flakes per cell, so the weather reads. */
const densityOf = (p: Props) => (p.mode === 'pet' ? 1.4 : 1)

// The newest props and state of each instance, for its timer and pointer to read.
const latest = new WeakMap<object, { props: Props; state: State }>()
// The desk's place as last posted, so it is posted only when it moves.
const posted = new WeakMap<object, string>()

/**
 * Where the corner desk stands, for the tall sky to keep its twister clear:
 * from the region's right edge and its bottom, as the region is laid out from
 * there (above the prompt, by the right edge) and the hooks module knows
 * neither its width nor its height.
 */
const deskOf = (p: Props, s: State, size: Size) =>
  p.mode === 'pet'
    ? {
        right: size.cols - Math.round(s.roam.at.x),
        columns: size.pw,
        below: size.rows - Math.round(s.roam.at.y) - size.ph,
        rows: size.ph,
      }
    : null

/** The region, and the desk inside it (the whole region but for the roaming pet). */
const sizeOf = (p: Props, s: ClientSurface<State>) => {
  const cols = Math.max(1, s.columns || (p.mode === 'pet' ? p.roomCols : undefined) || p.cols)
  const rows = Math.max(1, s.rows || (p.mode === 'pet' ? p.roomRows : undefined) || p.rows)
  return { cols, rows, pw: Math.min(cols, p.cols), ph: Math.min(rows, p.rows) }
}

type Size = ReturnType<typeof sizeOf>

const ease = (from: number, to: number) =>
  Math.abs(to - from) <= GROW_PER_FRAME ? to : from + Math.sign(to - from) * GROW_PER_FRAME

const SAY_PACK = 'packing up!'
const SAY_UNPACK = 'ahh, roomy!'

const draw = (p: Props, s: State, size: Size, left: number, right: number): Canvas => {
  if (p.mode === 'pane') return composePane(p, { t: s.t, left, right, moodT: s.moodT, petT: s.petT }, size.cols, size.rows)
  if (p.mode !== 'pet') return composeScene(p, s.t, left, right, size.cols, size.rows)
  const { roam } = s
  const region = canvas(size.cols, size.rows)
  const x = Math.round(roam.at.x)
  const y = Math.round(roam.at.y)
  if (roam.phase === 'walk') {
    const facing = roam.to.x >= roam.at.x ? 1 : -1
    blit(region, composeWalker(p, s.t, facing, size.pw, size.ph, roam.phaseT), x, y)
  } else {
    const pack = packedness(roam)
    const say = roam.phase === 'pack' ? SAY_PACK : roam.phase === 'unpack' ? SAY_UNPACK : undefined
    const anim = { t: s.t, left, right, moodT: s.moodT, petT: s.petT, pack, say }
    blit(region, composePet(p, anim, size.pw, size.ph), x, y)
  }
  return region
}

const next = (s: State, p: Props, size: Size, beneath: ClientSurface<State>['beneath']): State => {
  const t = s.t + 1
  const left = ease(s.left, p.left)
  const right = ease(s.right, p.right)
  const moodT = p.mood === s.mood ? s.moodT : t
  const isRoaming = p.mode === 'pet' && p.isRoaming
  const roam = stepRoam(s.roam, beneath, size.cols, size.rows, size.pw, size.ph, isRoaming)
  const base = { ...s, t, left, right, mood: p.mood, moodT, roam }
  const isNewSky =
    s.sky.kind !== p.weather || s.sky.isHeavy !== p.isHeavy || s.sky.w !== size.cols || s.sky.h !== size.rows
  if (isNewSky) return { ...base, sky: initSky(p.weather, p.isHeavy, size.cols, size.rows, Math.random, densityOf(p)) }
  return { ...base, sky: stepSky(s.sky, draw(p, base, size, left, right), t, Math.random, groundOf(p, size)) }
}

const groundOf = (p: Props, size: Size) => (p.mode === 'pane' ? paneGround(size.rows) : size.rows)

const Scene: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  const size = sizeOf(props, surface)

  let state = surface.state
  if (state === undefined) {
    state = {
      t: 0,
      left: 0,
      right: 0,
      mood: props.mood,
      moodT: 0,
      petT: 0,
      sky: initSky(props.weather, props.isHeavy, size.cols, size.rows, Math.random, densityOf(props)),
      roam: startRoam(size.cols, size.rows, size.pw, size.ph),
    }
    surface.setState(state)
    let ticks = 0
    surface.every(FRAME_MS, () => {
      const now = latest.get(surface)
      ticks += 1
      if (!now || surface.isMotionReduced) return
      // Unfocused (another window has the focus): slower, not stopped, so a desk beside it still lives.
      if (!surface.isWindowFocused && ticks % UNFOCUSED_EVERY !== 0) return
      const size = sizeOf(now.props, surface)
      const moved = next(now.state, now.props, size, surface.beneath)
      latest.set(surface, { props: now.props, state: moved })
      surface.setState(moved)
      const desk = deskOf(now.props, moved, size)
      if (desk && JSON.stringify(desk) !== posted.get(surface)) {
        posted.set(surface, JSON.stringify(desk))
        surface.post({ desk })
      }
    })
    // On the desk: a button folds, spreads the sky or closes; anywhere else pets it.
    // In the pane, which has no buttons, a click anywhere pets it.
    surface.onPointer(event => {
      const now = latest.get(surface)
      if (!now || event.type !== 'down') return
      if (now.props.mode === 'pane') {
        const petted = { ...now.state, petT: Math.max(1, now.state.t) }
        latest.set(surface, { props: now.props, state: petted })
        surface.setState(petted)
        return
      }
      if (now.props.mode !== 'pet') return
      const { roam } = now.state
      if (roam.phase !== 'sit') return
      const at = sizeOf(now.props, surface)
      const x = event.x - Math.round(roam.at.x)
      const y = event.y - Math.round(roam.at.y)
      if (x < 0 || y < 0 || x >= at.pw || y >= at.ph) return
      const button = buttonAt(now.props, at.pw, at.ph, x, y)
      if (button) {
        // A later post in the same frame replaces this one: it carries the desk too.
        const desk = deskOf(now.props, now.state, at)
        surface.post(desk ? { action: button, desk } : { action: button })
        return
      }
      const petted = { ...now.state, petT: Math.max(1, now.state.t) }
      latest.set(surface, { props: now.props, state: petted })
      surface.setState(petted)
    })
  }
  latest.set(surface, { props, state })

  // With motion reduced: the stacks at their height, nothing falling.
  const isStill = surface.isMotionReduced
  const scene = draw(props, state, size, isStill ? props.left : state.left, isStill ? props.right : state.right)
  // Over the transcript, the sky passes behind its text.
  mask(scene, surface.beneath)
  // The pet's sky is a column over its home, under the tall sky's: it stays
  // where it is when the pet moves house, and the pet walks out of it.
  if (props.mode === 'pet') {
    const home = homeOf(size.cols, size.rows, size.pw, size.ph)
    mask(scene, [
      { x: 0, y: 0, columns: home.x, rows: size.rows },
      { x: home.x + size.pw, y: 0, columns: size.cols, rows: size.rows },
    ])
  }
  if (state.sky.w === size.cols && state.sky.h === size.rows) drawSky(scene, state.sky, state.t, props.isNight, groundOf(props, size))

  return (
    <Box flexDirection="column" width={size.cols} height={size.rows}>
      {toRuns(scene).map(runs => (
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

export default Scene
