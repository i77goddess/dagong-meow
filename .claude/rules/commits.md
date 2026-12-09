# Commits

```
<type>(<scope>): <imperative subject, ≤ 50 chars>

<Verb-led block heading>:
- concrete change, naming the file / function / option

Verified:
- claude plugin test .: <n> pass, 0 fail
```

- type: `feat` `fix` `refactor` `perf` `test` `docs` `chore` `style`
- scope: the module (`pet` `scene` `sky` `roam` `wander` `art` `chip` `strip` `register`), `plugin` for the manifest or version, `readme` for the READMEs; omit it when many modules change.
- Body blocks as needed: what changed (always), tests, docs synced. `Verified:` with real commands and results is required for any code change.
- Subject only: typo fixes and merge / revert / cherry-pick.
- Pass multi-line messages through a heredoc, not several `-m`.

## Before committing

- `claude plugin test .` passes.
- User-visible changes are in both `README.md` and `README.zh-CN.md`.
- A release bumps the version, which lives only in `.claude-plugin/plugin.json` (`marketplace.json` has none).
- The repo is public: keep local paths, email addresses and names of unrelated projects out of files and messages. Generated and local files are covered by `.gitignore`; extend it rather than leaving files unstaged by hand.
