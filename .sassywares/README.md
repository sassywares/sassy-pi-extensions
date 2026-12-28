# .sassywares

Project config and tooling for the Sassy Skills suite. Written by `sassy-setup`.

## Skills

Installed from upstream with the open `skills` CLI, in one of two scopes:

- **Project** — installed into `.agents/skills/` and pinned in `skills-lock.json`;
  commit these for a shared project installation.
- **User** — `~/.agents/skills/`, for one person across projects; nothing is
  committed here. Harness-specific links may be created when applicable.

```bash
npx skills add sassywares/sassy-skills -p
npx skills add sassywares/sassy-skills -g
npx skills check -p --source sassywares/sassy-skills
npx skills check -g --source sassywares/sassy-skills
npx skills update -p --source sassywares/sassy-skills
npx skills update -g --source sassywares/sassy-skills
npx skills remove sassywares/sassy-skills -p
npx skills remove sassywares/sassy-skills -g
```

Choose the project (`-p`) or user (`-g`) commands deliberately. Check is
read-only; updates and removal change the selected installation. Refreshing the
suite is your decision — nothing here updates itself. Harness-specific links,
including `.claude/skills/` where applicable, depend on the selected agents and
installation. Reload your harness after changes (`/reload` in pi, a new session
in Claude Code).

To restore a project from its lock, first inspect and preserve **all** affected
local edits and unrelated installed content: this command operates on the whole
project lock and can replace installed files, even when the fetched content
matches the lock. A frozen lock also rejects fetched-content mismatches.

```bash
npx skills install --frozen-lockfile
```

## Agents

The skills dispatch five bundled roles by name — `scout`, `worker`, `reviewer`,
`simplifier`, and `validator`. Follow [Sassy Skills installation](https://github.com/sassywares/sassy-skills#installation),
then use `sassy-setup` check to inspect native definitions in existing projects;
check never wires roles. To add genuinely missing roles, explicitly request a fresh
`sassy-setup` `mode:init`, which previews additions and wires only approved ones.
Installing skills alone does not register them. Existing same-named definitions
and legacy links are left in place.

## Missing skills

If a skill tells you another skill is missing, choose the explicit project or user `add` command above and reload the harness. For a project lock restore, heed the whole-project preservation warning above first.

## Config

`config.yaml` holds the project's paths, git topology, and PR defaults. Every key is documented inline, including its allowed values, and the full schema is in the `sassy-setup` skill's `references/config.md`. Verify the setup still matches the tree — the config, the hooks it names, and the vendored pin when the suite is installed in project scope:

```bash
.agents/skills/sassy-setup/scripts/detect.sh --root . --check   # ~/.agents/skills/... for user scope
```

The detector is offline and read-only. Setup `mode:check` runs it and separately inspects native roles without wiring them; under its setup commit gate, it may commit existing eligible setup-owned changes with approval. Neither moves the pin. Both explicitly scoped CLI checks above look for upstream updates without installing them; only `-p` compares installed project files with `skills-lock.json`, while `-g` is not a local edit check.

## Workspace scripts

In a `workspace` project, `.sassywares/workspace/` holds the scripts that work
across the sibling repos, next to the `snapshot` that versions the glue:

```bash
.sassywares/workspace/branches          # branch + dirty marker per repo
.sassywares/workspace/pull              # fetch, then ff-only per repo
.sassywares/workspace/checkout-bases    # put each repo on its base
.sassywares/workspace/snapshot          # commit + push the glue
```

Each one also has an alias in the project manifest (`workspace:branches`,
`workspace:pull`, `workspace:checkout-bases`, `workspace:snapshot`), so
`npm run workspace:pull` — or the equivalent for the runner this project uses —
works from the root.

They read the repo inventory and the PR bases from `repos:` in `config.yaml`, so
there is no second base map to keep in step. They are this project's files:
extend them freely — just run the snapshot afterwards, since they live in the
mirrored tree. The `sassy-*` skills do their own git and never call them.

## Hooks

`hooks.pr` names project skills that run inside the PR pipeline, keyed by the PR's **head** branch: `"*"` for every PR, an exact branch, or a family such as `release/*`, overriding per point (`before_create`, `after_create`, `before_merge`, `after_merge`). An entry is `<skill> <args…>`; the args mean whatever that skill says they mean — `mode:auto` pre-authorizes the step. Hooks are ordinary skills in `.agents/skills/`, which makes them **code**: review them like code, and never point a hook at a copy of a suite skill. Under `commit.branch: current` there is no PR, so these hooks do not run.
