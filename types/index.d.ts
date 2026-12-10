/** What the little worker is doing, derived from the session's events. */
export type Mood =
  | 'coffee' // idle: sipping coffee
  | 'think' // the model is working between tool calls: typing, thought bubble
  | 'code' // Edit / Write / Bash running: furious typing, code flying
  | 'read' // Read / Grep / Glob / web: eyes scanning
  | 'error' // a tool failed or was refused: sweating, scratching head
  | 'ask' // waiting on the person: hand raised, question mark
  | 'done' // a turn just finished: arms up
  | 'sleep' // idle for a long while: dozing

/** Who sits at the desk. */
export type Species = 'cat' | 'owl' | 'robot' | 'human'

export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'storm'

export type Weather = {
  kind: WeatherKind
  isHeavy: boolean
  isNight: boolean
  tempC?: number
  place?: string
  /** `$.clock.now()` milliseconds when it was fetched. */
  at: number
}

/** What the drawings read: the mood and the two stacks' sources. */
export type DeskView = {
  mood: Mood
  turns: number
  /** Context window fill, 0 to 100; null before the first response. */
  ctx: number | null
  /** The plan's 5-hour and weekly windows, percent used; null without a reading. */
  fiveHour: number | null
  week: number | null
}

/** How the corner shows the pet: whole, folded to a chip, or not at all. */
export type Shown = 'pet' | 'chip' | 'off'

/** Where the tall sky falls: a column over the pet, the whole window, or nowhere. */
export type SkyArea = 'column' | 'window' | 'off'

/**
 * The corner desk's cells: its left edge `right` columns in from its float's
 * right edge, its bottom `below` rows up from the float's bottom.
 */
export type DeskPlace = { right: number; columns: number; below: number; rows: number }

declare module 'claude-code' {
  interface PluginState {
    'dagong-meow': {
      view: Shaped<DeskView>
      weather: Shaped<Weather | null>
      override: WeatherKind | null
      species: Species | null
      shown: Shown
      /** The sky button's choice, over the skyArea setting; null follows the setting. */
      skyArea: SkyArea | null
      /** Clicks on the corner's strip while the pet roams the screen: each one pets it. */
      petPings: number
      /** Where the corner desk stands, as it posts: columns in from its float's right edge. Null before its first post. */
      desk: DeskPlace | null
    }
  }
}
