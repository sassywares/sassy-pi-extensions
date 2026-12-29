# Pi Extensions — Agent Guide

## What this is

A pi package containing the Sassywares extensions.

- Local: `~/Documents/Workspace/Sassywares/sassy-pi-extensions`
- Remote: `sassywares/sassy-pi-extensions`
- Package: `@sassywares/pi-extensions`

This repo is the source of truth for the extensions. Do not keep separate copies under `~/.pi/agent/extensions/`; pi would load both and register duplicate tools and commands.

This package owns the `subagent` tool, discovery, and profile resolution. Sassy Skills owns the bundled roles and the rules for missing-only native wiring. Leave existing local definitions and legacy links alone when testing the bundle.

The repos split cleanly:

| Repo | Owns |
|---|---|
| `sassy-pi-extensions` | Tools and commands: auto-title, web search, handoff, subagent, modes. |
| `sassy-skills` | Portable workflows and the five bundled `scout`, `worker`, `reviewer`, `simplifier`, and `validator` roles. |
| `sassy-agents` | The older, separate distribution; existing definitions and profiles may still be in use. |

## Layout

```text
sassy-pi-extensions/
├── extensions/
│   ├── auto-title.ts
│   ├── handoff.ts
│   ├── web-search.ts
│   ├── modes/
│   │   ├── backends.ts
│   │   └── index.ts
│   ├── usage/
│   │   ├── acquisition.ts
│   │   ├── provider.ts
│   │   ├── context.ts
│   │   ├── footer.ts
│   │   ├── profiles.ts
│   │   └── index.ts
│   └── subagent/
│       ├── agent-ui.ts
│       ├── history.ts
│       ├── agents.ts
│       ├── index.ts
│       ├── jobs.ts
│       └── pinkshift.ts
├── .github/workflows/
│   └── publish.yml
├── .agents/skills/
│   └── sassy-pi-extensions-release/
│       └── SKILL.md
├── .sassywares/
│   ├── config.yaml
│   └── README.md
├── bin/
│   ├── release
│   └── release-ignore
├── AGENTS.md
├── CONCEPTS.md
├── LICENSE
├── NOTICE
├── README.md
└── package.json
```

| Path | Role |
|---|---|
| `extensions/auto-title.ts` | Automatic session naming and the `/title` command. |
| `extensions/web-search.ts` | `web_search` and `web_fetch` tools backed by Exa. |
| `extensions/handoff.ts` | `/handoff` command and session replacement. |
| `extensions/modes/` | Ask/work modes, and the read-only bash backends behind ask mode. |
| `extensions/subagent/` | The `subagent` tool, agent discovery, and profile resolution. |
| `.github/workflows/publish.yml` | Publishes to npm when a `v*` tag is pushed, choosing the dist-tag from the version. |
| `.sassywares/config.yaml` | Sassy Skills config: commit on the current branch, and the `after_push` release hook. |
| `.sassywares/README.md` | What the `.sassywares/` folder is. |
| `bin/release` | Vendored release script (from [sassywares/sassy-release](https://github.com/sassywares/sassy-release)). |
| `.agents/skills/sassy-pi-extensions-release/` | Project skill that runs `bin/release`; `hooks.push` calls it. |
| `bin/release-ignore` | Paths that do not count as consumer-facing when the release script decides whether to bump. |
| `package.json` | Pi package manifest. Lists the extensions under `pi.extensions`. |

## How to run

Install the working tree as a local package:

```bash
pi install ~/Documents/Workspace/Sassywares/sassy-pi-extensions
```

Local installs are read in place. After an extension edit, run `/reload` in pi.

One-off load without changing settings:

```bash
pi -e ~/Documents/Workspace/Sassywares/sassy-pi-extensions
```

To exercise `subagent` end to end, use a disposable setup with bundled roles wired as described in [README.md](README.md#quick-start), or standalone fixture definitions for parser and profile tests.

## Branches: `main` only

`main` is the only branch and the only current release line. There is no `anthropic` branch or supported provider-specific release. The historical npm `anthropic` dist-tag remains published but is not a current or supported install path.

Provider choice is configuration, not a branch:

- Only agents with a `profiles:` list use profile selection. Pinned definitions and unpinned bundled roles keep their existing behavior.
- Which profile a profiled dispatch uses is decided at run time: the `subagent` tool's `profile` parameter, then `PI_SASSY_PROFILE`, then `sassy.profile` in settings, then the built-in default `deepseek`.
- The existing merged settings read project above user. This is profile compatibility, not a private per-role settings surface. Keep concrete personal choices out of shared project configuration.

Rules:

- **Never reintroduce a provider branch.** Preserve existing pins and profiles; don't add concrete model or provider choices to the bundled roles.
- **The idle watchdog never fires while a tool runs, but a tool ceiling does.** `extensions/subagent/index.ts` tracks the set of in-flight `toolCallId`s from the child's `tool_execution_start`/`tool_execution_end` events (`nextToolsInFlight`: a duplicate start is harmless, an end for an unknown id is ignored, and `turn_end` clears the set because Pi awaits every tool before ending a turn, so a missed end cannot pause the watchdog for the rest of the run) and `watchdogTimeoutFor` picks the timer: the idle timeout (`PI_SUBAGENT_IDLE_TIMEOUT_MS`, default 2 min) when the set is empty, otherwise the tool ceiling (`PI_SUBAGENT_TOOL_TIMEOUT_MS`, default 30 min, `0` disables only the ceiling). Tools do not reliably have their own timeout (Pi's bash has none by default), so the ceiling is the backstop. The ceiling starts when the first tool begins, is not reset by tool output, and clears when the last tool ends; the full idle window then restarts. Abort and kill paths are unchanged. Telemetry records `watchdogPhase` (`"idle"`, `"tool"`, or `null` when not watchdog-killed).
- **The worker monitor is session-scoped.** `history.ts` owns per-worker IDs, usage, transcripts and targeted cancellation; `agent-ui.ts` exposes inline selection in the live widget and `/agents`, including finished rows until session reset. Selection and cancellation confirmation retain the exact worker ID across completion. Scroll offsets persist across views until session reset. Conversation `i` toggles IDs, Tab selects tools, Enter expands them, `x` requests cancellation, Esc returns to chat, and `s` opens steering (Enter submits and Esc cancels); only an exact running worker can be steered, and Ask refuses it. Queued acknowledgement is not proof of action.
- **TUI children use RPC.** Foreground and background TUI children use correlated prompt and steer commands; print children use JSON print mode and cannot be steered. Child UI requests requiring responses are cancelled, not forwarded. RPC errors and timeouts must remain visible.
- **Subagent jobs belong to the session.** `jobs.ts` shares a FIFO child-process budget (default three) across dispatches. TUI dispatches default to background; print and explicit foreground dispatches wait inline. A foreground TUI run can transfer to the session with Ctrl+Shift+B or `/background`. Ask mode blocks new launches and pauses the queue, but running children remain unrestricted. Shutdown cancels work and suppresses stale delivery.
- **A missing profile is an error, never a fallback.** `resolveAgentModel` in `extensions/subagent/agents.ts` keeps that guarantee; do not soften it.
- **The default profile name is `deepseek`.** It affects model selection only for profiled definitions. A label in an individual result is not evidence that an unpinned definition used a profile.
- **Bundled roster edits do not belong here.** Make those in `sassy-skills`.

## Adding an extension

1. Create `extensions/<name>.ts`, or `extensions/<name>/index.ts` for a multi-file extension.
2. Add its path to `pi.extensions` in `package.json`.
3. Document it in `README.md` under **Extensions** and **Configuration**.
4. Run `/reload` and verify the new surface appears once.

## Usage and Pinkshift

Usage's first-row login name is derived from Pi's running agent directory, never cwd, subagent profiles or Pinkshift. Keep login metadata out of the render path: only an explicit `/profiles` invokes the fixed user-installed helper, with the actual agent directory pinned, and shows validated metadata only. Validate `PI_PROFILES_STATE_DIR` before normalization (absolute or `~/`, no colons or `..` components). A nonempty override selects only that store. Otherwise use the default `~/.sassywares/pi-profiles` helper when its root exists, the legacy helper only when absent. Match the router: a legacy config without new config or profiles still selects real `~/.pi/profiles` directories after bin installation and after rollback. Never fall back to a second helper on failure.

`extensions/subagent/pinkshift.ts` uses a separate synchronous `pinkshift:prepare-child` request at spawn. Preserve ordinary model and thinking inheritance when the selected model has no participating router, but strip stale `PINKSHIFT_DELEGATION_CONTEXT` from the child environment. Use only the router’s own entry file, required startup flag and child context. Never infer a pin from an inherited profile label. Hold the lease until spawn fails or the process exits, not until a background acknowledgement, RPC settlement or shutdown timeout. Bound the shutdown wait and report possible orphan PIDs. Keep the physical answer visible in worker results and monitor rows.

Keep `pinkshift:selection` optional and display-only. Validate scope and match the active virtual provider and model ID before replacing the model label. Never use event data for credentials, allowance acquisition or context accounting. Clear the override on `null`, model or thinking changes, tree navigation and footer teardown. Cover both scopes and the standard fallback in `tests/usage.test.ts`.

## Editing or removing

- Edit files under `extensions/`.
- To remove an extension, delete it, remove its entry from `pi.extensions`, and update the README.
- Do not add a build step. Pi loads TypeScript directly with jiti.
- Do not add agents, skills, prompts, or themes to this package. The bundled roles and skills live in `sassy-skills`.

## Agent discovery and profiles

Agent parsing lives in `extensions/subagent/agents.ts`. It supports three agent shapes:

```yaml
profiles:
  - name: deepseek
    model: deepseek/deepseek-flash
    thinking: low
```

```yaml
model: openai/gpt-4o
thinking: low
```

```yaml
# neither: inherit model and thinking, except under Pinkshift Auto
```

Rules enforced there:

- Profile names are lowercase letters, digits, and dashes, and must be unique within an agent.
- Profile models are intended as `provider/id`, but the parser checks only that the trimmed value is nonempty and contains `/`; a plain model pin is only trimmed. Neither check validates model availability. Profile `thinking` is one of `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`; top-level `thinking` is only trimmed by the parser and resolved at runtime.
- `profiles:` and `model:` are mutually exclusive — pinning a model and offering profiles at once is a parse error.
- A bad file is reported when its agent is dispatched; discovery keeps walking the directory.

When changing discovery or parsing, verify all three shapes and malformed definitions with disposable fixtures. Don't rely on a second checkout or modifying a user's native definitions to test the parser.

## Testing

Focused automated tests use Bun (`bun test tests/subagent-dispatch.test.ts`); Pi peer dependencies must be available. Also verify manually:

- `pi -e ~/Documents/Workspace/Sassywares/sassy-pi-extensions` loads without errors.
- `web_search` works with and without `EXA_API_KEY`.
- `web_fetch` returns page text, and rejects `http://localhost:3000` and private IPs.
- `/title`, `/title <text>`, automatic naming, and `PI_AUTO_TITLE=0`.
- `/handoff <goal>` opens an editable prompt in a new session for manual submission; mode-like text is part of the goal, not a command option. Check single-phase, remaining-work and ambiguous plan goals, including a target without `sassy-work`. `bun test tests/handoff.test.ts` exercises the command offline with a fake completion.
- `subagent` runs a single task and a chain using `{previous}` against disposable definitions; a project-scope dispatch selects the intended project definition without changing any user definition.
- Start a long background worker, chat and interrupt an unrelated response; verify one eventual outcome. Check shared concurrency, queueing, inline and print behavior, session-switch cancellation, and Ask warnings, blocked launches and paused queue while running workers continue. Transfer explicit foreground work with Ctrl+Shift+B on a terminal that distinguishes it and with `/background`; verify the same worker delivers once after caller interruption.
- In the worker monitor, steer two concurrent same-role workers separately with conversation `s` and Enter; verify Esc cancels, Ask refuses, queued and finished workers reject steering, and eventual results rather than acknowledgements establish action. Cancel a queued worker and one running worker, and verify siblings finish. Check status and per-worker usage, transcript scrolling, finished rows via `/agents`, editor draft and focus preservation, and that Ctrl+B remains untouched.
- A fixture dispatch with a known profile uses its declared model; the same dispatch with a missing profile fails with the available names. Check environment and merged-settings precedence only in disposable configuration.
- `/modes` reports `sandbox-exec` or `bwrap`, and the footer's right-aligned mode matches.
- With a disposable `pi-profiles` setup, check the full right-aligned login name (or no name at narrow widths), all stored providers and methods grouped under their profiles on opening `/profiles`, scrolling in a short terminal and Esc to close. Confirm a default process in a routed project still says `default` and a missing helper leaves the footer unchanged.
- The usage extension owns three responsive monochrome theme-dim main rows: home-abbreviated location, statistics and provider/model, then context and right-aligned mode, while preserving other extension statuses. Check full-model context percentage, the single-space valid compaction threshold marker and absence of a raw token pair. Compare Codex and Anthropic reported windows and DeepSeek balance with their sources; test account switches, expiry, narrow widths and silent failures. Confirm idle countdowns do not issue network requests.
- In ask mode, `touch x` fails with `Operation not permitted`, while `git log` and `rg` still work.
- In ask mode, `edit` and `write` are absent from the tool list and are blocked if called anyway.
- `alt+m` returns to work mode with the original toolset and no `[ASK MODE ACTIVE]` context left.
- Switching ask -> work mid-session answers work on the next turn, and work -> ask answers ask.
- Only one mode notice is present in context at a time (check with `/context` or a debug extension).
- A subagent running bash `sleep 130` completes (the idle watchdog does not fire during a tool).
- With `PI_SUBAGENT_IDLE_TIMEOUT_MS=5000`, a silent `sleep 10` tool completes, while a model-phase hang is still killed with the idle message.
- With `PI_SUBAGENT_TOOL_TIMEOUT_MS=5000`, a `sleep 10` tool is killed with "Subagent tool ran for 5000ms without finishing; terminated by watchdog."
- With `PI_SUBAGENT_IDLE_TIMEOUT_MS=0`, a subagent is never idle-killed.
- With `PI_SUBAGENT_TOOL_TIMEOUT_MS=0`, a long silent tool (e.g. `sleep 10` under a 5s idle timeout) is not killed by the ceiling.

## Releasing

Releases go through `sassy-ship`, with `commit.branch: current` in `.sassywares/config.yaml`: the approved work is committed (Conventional Commits, written by `sassy-commit`) and pushed to `main` through ship's review gate, and nothing is pushed or tagged outside it, except the documented recovery below. After the push succeeds, the `hooks.push` `after_push` hook (`hooks.push."*".after_push: [sassy-pi-extensions-release]`) runs the `sassy-pi-extensions-release` project skill (`.agents/skills/sassy-pi-extensions-release/SKILL.md`). The skill runs the vendored `bin/release` script, which:

1. Refuses on a dirty tree.
2. Checks whether consumer-facing files changed since the highest `v*` tag on origin. If none did, it says so and exits.
3. Bumps the patch version in `package.json`, commits `chore: release v<version>`, and pushes `main`.
4. Creates the annotated tag `v<version>` and pushes only that tag.

The script comes from [sassywares/sassy-release](https://github.com/sassywares/sassy-release) and is vendored into each repo. Refresh the vendored copy by comparing its `# sassy-release vN` header with the repo's latest tag.

**Tagging is mandatory.** Every version bump ships to npm, so a bumped version that is not tagged is a release that silently never happened. The tag triggers the OIDC workflow; without it, the npm package drifts behind `main` and every consumer installs a stale extension. The script guarantees the tag: a version already above the highest tag is tagged as-is instead of bumped again.

**Consumer-facing files.** `bin/release-ignore` lists the paths that do not count: `AGENTS.md`, `docs/`, `tests/`, `.sassywares/`, `.github/`, `.agents/`, `.claude/`, `scripts/`, `bin/release`, `bin/release-ignore`, and `.gitignore`. That is the script's default ignore list plus `.gitignore`, so editing `.gitignore` alone does not cut a release. Everything else counts: `extensions/`, `README.md`, `CONCEPTS.md`, `NOTICE`, `LICENSE`, and `package.json`. Keep the file in step with the repo layout: a new top-level path that consumers do not receive belongs in it.

**Minor, major, and prereleases are hand-edited.** Write the new `version` in `package.json` yourself (for example `0.5.0` or `0.5.0-beta.1`) in the commit you ship; the script then tags it as-is. A hand-written version must be >= the highest tag on origin, or the script stops. Update the docs in the same commit (see [Docs upkeep](#docs-upkeep)).

**A prerelease is never auto-bumped.** After `0.5.0-beta.1` is tagged, any later consumer-facing change makes the script stop with an error until the next version (`0.5.0-beta.2`, or the stable `0.5.0`) is hand-set in `package.json` and committed. The dist-tag channels below follow the version, so a beta line stays on `beta` until a stable version is written by hand.

**Recovery.** If a run failed between the commit and the tag, or a push failed, run `bin/release` from a clean `main`; it is idempotent and finishes the tag instead of bumping twice. If any step fails, report the failure; never continue silently.

### Publishing

Publishing uses npm trusted publishing (OIDC). There is no `NPM_TOKEN` secret. The workflow gets a short-lived token from GitHub Actions and npm generates provenance automatically. Pushing a `v*` tag triggers `.github/workflows/publish.yml`.

`.github/workflows/publish.yml` requires:

- `permissions.id-token: write` and `permissions.contents: read`
- npm CLI 11.5.1 or later (the workflow updates npm and uses Node 24)
- a trusted publisher configured on npmjs.com for `@sassywares/pi-extensions`:
  - organization: `sassywares`
  - repository: `sassy-pi-extensions`
  - workflow filename: `publish.yml`
  - environment: blank
  - allowed actions: allow `npm publish` (not stage-only)

OIDC cannot publish the first version of a package, because the package settings page does not exist yet. Bootstrap once with a manual publish, then configure the trusted publisher.

After a release, watch the Publish workflow under the repo's Actions tab and confirm `npm view @sassywares/pi-extensions version` equals the new version.

The workflow skips publishing when the tag's version already exists on npm, so a manually published tag can be pushed safely. A new trusted publisher must complete its first OIDC publish within 2 days of being configured, or npm expires the configuration.

### Release channels (npm dist-tags)

Every release ships from `main`. The workflow still derives the dist-tag from the version, so a prerelease can never hijack `latest`:

| Version | Dist-tag | Install |
|---|---|---|
| `<x.y.z>` | `latest` | `npm:@sassywares/pi-extensions@<x.y.z>` |
| `<x.y.z>-beta.1` | `beta` | `npm:@sassywares/pi-extensions@<x.y.z>-beta.1` or `@beta` |

Guards in the workflow:

- The tagged commit must be an ancestor of `main`.
- A stable version publishes to `latest`.
- A prerelease publishes under the dist-tag named by its identifier (`-beta.1` → `beta`) and may never use `latest`.

There are no supported provider-specific dist-tags; the historical `anthropic` tag is not a current install path. Selecting Anthropic is a profile choice in settings, not an install choice.

## Docs upkeep

Any change to user-visible behavior, install steps, commands or keys, configuration, environment variables, requirements, or outputs updates `README.md` in the **same commit**. A stale README is a review finding, and a release never goes out with the README describing old behavior.

| Change | README section |
|---|---|
| New, removed, or renamed extension, tool, command, or key | **Extensions** table and that extension's subsection; **Repository layout**; **Contents** if a heading changed |
| New or changed environment variable or setting | **Configuration** table (and the extension's subsection if it describes the knob) |
| Network, filesystem, or credential behavior | **Security** |
| Subagent discovery, profile resolution, or parallelism | **Subagent** and **Model profiles** |
| Ask/work mode behavior or sandbox backends | **Modes** |
| Install steps or requirements | **Quick start** |
| Files added, moved, or removed | **Repository layout** (and the tree in this file's **Layout**) |
| Manual check procedure | **Development** and this file's **Testing** |
| Release flow or channels | **Model profiles** (channels) and **Releasing**, and this file's **Releasing** |
| Derived-from-pi code changes | **Provenance** and `NOTICE` |

- Update `CONCEPTS.md` when a user-facing term is added or renamed.
- Update this file when a rule or an architecture fact changes.
- **Version pins.** The README carries no literal version pins, and the release script never edits the README, so a pin would go stale on every release.

## Conventions

- **Host packages are peers.** `@earendil-works/pi-coding-agent` and `typebox` stay in `peerDependencies` with `"*"`. Never put them in `dependencies`; pi supplies them.
- **No build output.** Extensions ship as TypeScript source.
- **No secrets.** Read configuration from the environment at call time. Never commit keys.
- **No background resources.** Do not start servers, watchers, or timers in the extension factory.
- **Small surface.** Prefer one clear tool or command per extension. Document every environment variable.
- **Fail closed.** Network tools must keep blocking localhost, private addresses, and credential-bearing URLs.
- **Attribute upstream.** `handoff` and `subagent` are derived from pi. Keep `NOTICE` current when they change.

## Knowledge store

- Vocabulary and naming: [`CONCEPTS.md`](CONCEPTS.md)
- Durable learnings and past bugs: `docs/solutions/` (the folder is created on the first write). Read the relevant entry before re-investigating a problem.
- Document new solved problems there rather than in code comments.
