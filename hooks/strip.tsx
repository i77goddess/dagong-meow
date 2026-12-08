// The pet's corner while it roams the screen: just its bottom row, the
// meters and the buttons, still clickable. A click elsewhere on it pets the
// pet, wherever it is.

import type { ClientModule } from 'claude-code'

import { toRuns } from './art'
import { buttonAt, composeStrip, type PetProps } from './pet'

const latest = new WeakMap<object, PetProps>()

const Strip: ClientModule<PetProps, true> = (props, surface) => {
  const { Box, Text } = surface.elements
  const w = Math.max(1, surface.columns || props.cols)
  if (surface.state === undefined) {
    surface.setState(true)
    surface.onPointer(event => {
      const now = latest.get(surface)
      if (!now || event.type !== 'down') return
      const width = Math.max(1, surface.columns || now.cols)
      surface.post({ action: buttonAt(now, width, 1, event.x, 0) ?? 'pet' })
    })
  }
  latest.set(surface, props)
  return (
    <Box width={w} height={1}>
      {toRuns(composeStrip(props, w)).map(runs => (
        <Text wrap="truncate">
          {runs.map(run =>
            run.style === 'dim' ? <Text dimColor>{run.text}</Text> : run.style === 'bold' ? <Text bold>{run.text}</Text> : run.text,
          )}
        </Text>
      ))}
    </Box>
  )
}

export default Strip
