<!--
Maintainer notes (stripped before Claude reads this file):
- Shaped after https://code.claude.com/docs/en/memory and /best-practices:
  keep it short, write down only what the code doesn't tell, no
  IMPORTANT/caps. Rules that must always hold belong in a hook.
- Before adding a line, ask: could Claude find this by reading the repo,
  and would it go and look? If both are yes, leave it out.
- Workflows and rules live in .claude/rules/ (one topic per file):
  commits.md loads every session; hooks-code.md only when files under
  hooks/ or types/ are touched.
-->

# dagong-meow

A Claude Code plugin (a mod): a desk pet drawn above the prompt. Public; installed from this repository, which is its own marketplace.

## Commands

- Test: `claude plugin test .` (runs every `*.test.ts(x)`, about 35 s; no filter, so run the whole suite)
- Validate manifest and hooks: `claude plugin validate .`
- Type-check: `tsc -p . --noEmit`. It extends `.claude-plugin/types/tsconfig.json`, which the engine writes only when it loads the plugin from this folder (e.g. `claude --plugin-dir .`). Without it every file fails with `Cannot find module 'claude-code'`: that is a missing folder, not a code error.

## Language

English for code, comments, commit messages and docs. The README exists twice: `README.md` (English) and `README.zh-CN.md` (Chinese).
