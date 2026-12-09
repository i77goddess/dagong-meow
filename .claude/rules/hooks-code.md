---
paths:
  - "hooks/**"
  - "types/**"
---

# Working on the mod's code

- Before changing how the mod uses the engine (hooks, `$`, UI trees, `claude-code/testing`), load the `plugin-authoring` skill. The engine API isn't on npm and isn't guessable.
- `hooks/scene.tsx` and `hooks/sky.tsx` are `Client` modules on the drawing thread with their own frame clocks. `register.tsx` only hands them props: never move per-frame work into the hooks module.
- A change to user-visible behavior, commands or `userConfig` options updates both `README.md` (English) and `README.zh-CN.md` (Chinese).

## Comments

Say why the code is the way it is now: the constraint it relies on, what breaks if violated, why the obvious alternative fails. One or two lines. No issue IDs and no change history ("previously…", "before the fix…"); those belong in the commit message.
