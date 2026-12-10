<img src=".claude-plugin/icon.png" alt="dagong-meow" width="128" align="right">

# dagong-meow 打工喵

**English** | [中文](README.zh-CN.md)

*Dagong-meow* is Chinese for "the working cat". It is a tiny monochrome pet that lives in the bottom-right corner of Claude Code. It sits behind a laptop with a stack of papers on each side and the real local weather overhead, and it acts out whatever Claude is doing.

```
*          ╭───────────────╮    .
     .     │ it's snowing! │  *
           ╰───────v───────╯
   *         /\_/\        .   *
.~~~.       ( o.o )   .
|___|  *     > ^ <      .~~~.
|===|       ┌─────┐  *  [___]
[___]      m│  *  │ [_]  [__]
════════════════════════7═════
ctx 42% 5h 24% wk 61%  [^|-|x]
```

## Install

You need a recent Claude Code: one-line plugin install needs 2.1.275 or later. Type this in Claude Code's prompt:

```
/plugin install dagong-meow --marketplace i77goddess/dagong-meow
```

1. When asked `Add marketplace?`, press `y`.
2. Pick an install scope. Press Enter for "user scope", which loads the pet in every session.
3. The plugin's options come next: city, species and so on. You can skip them and change them any time in `/config`.

You can also install from a shell:

```
claude plugin install dagong-meow --marketplace i77goddess/dagong-meow
```

In the desktop app `/plugin` does not work. Instead:
1. Click **+** next to the prompt and choose **Plugins**.
2. Under **Add marketplace**, enter `i77goddess/dagong-meow`.
3. Click **Add plugin**.

Once it is installed, the pet appears in the terminal's fullscreen layout, in the corner above and to the right of the prompt, with the local weather drifting overhead.

## Update and uninstall

- **Update:** run `/plugin marketplace update dagong-meow`, then start a new session.
- **Put it away for a while:**
  - `/meow hide` folds it into a small tag.
  - `/meow close` closes it, and `/meow show` brings it back.
  - You can also disable it in `/plugin`.
- **Uninstall:** run `/plugin uninstall dagong-meow`, or `claude plugin uninstall dagong-meow` from a shell.
- **Also remove the plugin's source:** run `/plugin marketplace remove dagong-meow`.

## What it does

| Claude is… | The pet… |
| --- | --- |
| thinking | types at a steady pace, with `. o O` above its head |
| running Edit / Write / Bash | squints `=.=` and types furiously while code symbols fly off the keyboard |
| running Read / Grep / Glob / web | holds up a sheet of paper and reads |
| hitting a tool error or denial | goes `>_<`, sweats, scratches its head: "uh oh" |
| waiting for your approval | stares and waves: "need you!" |
| finishing a turn | `\( ^w^ )/` "ta-da!" |
| idle | sips coffee, stretches, yawns, chats about the weather, switching every few seconds |
| idle for over 10 minutes | dozes off `z z Z` |

- A speech bubble pops up when its state changes and fades after a few seconds.
- **Click it** to pet it. It says something happy and `<3` floats up. This needs mouse support in the terminal's fullscreen layout.
- The left stack is context usage. The right stack is the number of turns, also marked on the desk edge.
- The bottom row shows usage, for example `ctx 42% 5h 24% wk 61%`:
  - `ctx` is the current session's context.
  - `5h` and `wk` are the 5-hour and weekly limits. They only show for subscription accounts, after the first response.
  - Each value turns bold at 80%.
- The `[^|-|x]` buttons at the right end of the bottom row:
  - `^` spreads the weather over the whole terminal. Click it again (it becomes `v`) to bring it back to the strip above the pet.
  - `-` folds the pet into a small tag in the corner, such as `[* =^.^=]`. Click the tag to open it again.
  - `x` closes it, and it stays closed in new sessions too. Bring it back with `/meow show`.
- **Weather:**
  - clear: sun and birds by day, moon and stars at night
  - cloudy
  - fog
  - rain
  - snow, which piles up on the papers
  - storm: lightning flashes the scene, gusts of wind blow the rain sideways and send debris flying, and in a tall enough sky a twister now and then comes down on a clear spot anywhere in the sky, touching the ground or hanging in the air, never behind the pet or its desk, and lifts off again

  Rain and snow fall behind the conversation text and never cover it.

## Placement

- **The corner.** The pet floats above and to the right of the prompt and is transparent where empty, so it takes no width from the prompt.
  - The terminal caps how much room a float gets, commonly 40 columns × 8 rows. `/meow size` shows how much you have.
  - The `size` setting sets the corner's width and how tall it may grow: small (26×9), tall (30×16), huge (36×22), sky (30×60).
- **Moving house.** When something covers the desk, the pet moves somewhere free. Covering things include conversation text, the background bar of your input, and the added/removed-line bars when files are edited.
  1. It says "packing up!", puts the papers away and folds the laptop into a backpack `[###]`.
  2. It hops off with the backpack `[##]` to the nearest spot in the float's area that has stayed clear for the last few seconds. It can go up, down, left or right.
  3. It sets the desk up again: "ahh, roomy!"

  The rules:
  - It decides from how covered each spot has been on average over the last few seconds, so a bar that flashes by while an agent edits files won't send it running back and forth.
  - After a move it rests at least 12 seconds.
  - If every spot is covered, it stays put.
  - About 10 seconds after its home corner clears, it moves back.
  - How far it can move up or down depends on the float's height (`/meow size`). With only 8 rows it can only move sideways.
  - The `roam` setting turns this off.
- **Wandering the screen (optional).** With `petPlace` set to `screen`, the pet moves into the terminal's bottom layer, which spans the whole window.
  - That layer cannot see where text is, so the pet keeps to the place text rarely reaches: it walks up and down the right edge of the window.
  - While Claude works (a turn in progress, or waiting for your approval), it packs up and returns to sit above and to the right of the prompt, so it doesn't run around while you watch the work.
  - About 10 seconds after things go idle it heads out again: "off for a walk"… "nice spot!". It sits 20–55 seconds before trying another spot.
  - With `skyArea` set to `column`, the weather strip stays fixed above the bottom-right corner, and the pet walks in and out of that snow.
  - A full-width background bar can still cover part of it.
  - The pet itself can't be clicked in this mode. Above and to the right of the prompt there is just one row: the usage and the `[^|-|x]` buttons. The buttons work as usual, and clicking anywhere else on that row pets it.
  - The default is `corner`, the float described above.
- **The tall sky.** The weather above the corner is drawn in the terminal's bottom layer (the Underlay). It only shows in empty cells and never covers the conversation. The `skyArea` setting picks where:
  - `column` (default): a strip straight above the pet, running the full window height
  - `window`: the whole window
  - `off`: no tall sky
- Rain has streaks and splashes where it lands. Snow settles on the pet's head, the laptop and the papers for a while before it melts.
- **What you need:**
  - The terminal's fullscreen layout. The tall sky only exists there.
  - Or the desktop app's Code tab, which shows only the corner.

## Commands

- `/meow cat`, `/meow owl`, `/meow robot`, `/meow human` switch the pet.
- `/meow snow` (or `rain`, `storm`, `fog`, `cloudy`, `clear`) fixes the weather for this session. `/meow auto` goes back to live weather.
- `/meow wide` spreads the weather over the whole terminal. `/meow narrow` brings it back above the pet.
- `/meow hide` folds the pet into a tag, and `/meow show` opens it again (and brings it back if closed). `/meow close` closes it.
- `/meow size` shows how large the corner was actually drawn and how much room there is above the prompt.
- `/meow pane` opens the large pane version: the corner's desk, centred under a pane of sky, with the usage meters beneath it. Click it to pet the pet.

## Settings (plugin options in `/config`)

- `species`: the default pet (cat / owl / robot / human).
- `size`: corner size (small / tall / huge / sky).
- `skyArea`: where the tall weather goes (column / window / off).
- `roam`: whether the pet moves when text covers it. On by default.
- `petPlace`: where the pet lives: `corner`, the float (default), or `screen`, wandering the screen.
- `screenBottom`: in screen mode, how many rows the pet keeps above the window's bottom edge (6–14, default 8). When it is home in the bottom-right corner, its desk should sit right above the usage row:
  - If the usage row covers the desk, raise it by 1.
  - If there's an empty row between them, lower it by 1.

  In either place, a storm's twister touches down on the row above them.
- `location`: a city name for wttr.in, such as `Beijing`. Leave it empty to let wttr.in guess from your IP.
- `weather`: `auto` follows live weather, or pick one to fix it.
- `widget`: whether to show the pet in the corner.
- `autoOpen`: whether to also open the large pane when a session starts. Off by default.

Weather comes from wttr.in. It refreshes every 30 minutes, and sessions share the cache.

## Privacy

The weather comes from [wttr.in](https://wttr.in):
- The pet makes one request every 30 minutes, carrying the city you set in `location`.
- With `location` empty, wttr.in estimates your location from your IP address.
- With `weather` set to a fixed kind, no requests are made.

Apart from that the plugin makes no network requests and collects no data.

## License

[MIT](LICENSE)
