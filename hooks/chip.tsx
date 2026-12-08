// The folded pet: one small chip in the corner. A click unfolds it.

import type { ClientModule } from 'claude-code'

import { chipText, type ChipProps } from './pet'

const Chip: ClientModule<ChipProps, true> = (props, surface) => {
  const { Text } = surface.elements
  if (surface.state === undefined) {
    surface.setState(true)
    surface.onPointer(event => {
      if (event.type === 'down') surface.post({ action: 'show' })
    })
  }
  return (
    <Text dimColor wrap="truncate">
      {chipText(props)}
    </Text>
  )
}

export default Chip
