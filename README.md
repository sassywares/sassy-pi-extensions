# Sassy Pi Extensions

**A zesty power pack for pi — auto-titled sessions, real web access, clean handoffs, and isolated subagents. Install once, ship faster.**

Sassy Pi Extensions is the Sassywares pi suite. It names each session from its first real turn, gives the agent `web_search` and `web_fetch` tools backed by Exa, carries context into a fresh session with `/handoff`, and runs bounded work in isolated subagents.

The package is `@sassywares/pi-extensions`; the repo is `sassy-pi-extensions`. It ships the `subagent` tool, not agent definitions. [Sassy Skills](https://github.com/sassywares/sassy-skills) bundles `scout`, `worker`, `reviewer`, `simplifier`, and `validator`.

## Contents

- [Why this suite](#why-this-suite)
- [Quick start](#quick-start)
- [Extensions](#extensions)
  - [Auto-title](#auto-title)
  - [Web search and fetch](#web-search-and-fetch)
  - [Handoff](#handoff)
  - [Subagent](#subagent)
  - [Modes](#modes)
- [Configuration](#configuration)
- [Security](#security)
- [Provenance](#provenance)
- [Repository layout](#repository-layout)
- [Development](#development)
- [Releasing](#releasing)
- [Model profiles](#model-profiles)
- [Repository maintenance](#repository-maintenance)

## Why this suite

- **Zero config where it matters.** Exa runs through its public MCP endpoint; titles use the model you are already talking to; `/handoff` uses the current session's model.
- **Native surfaces.** Titles use pi's own session name, so they show up in the session picker, footer, and terminal title. Search, fetch, and subagents are ordinary tools the model can call.
- **Separate child contexts.** Subagents run in separate Pi processes. Context isolation does not enforce read-only access; see [Security](#security).
- **Opt out, not opt in.** Auto-titling stops with one environment variable. Manual titles always win.
- **Composable with Sassy Skills.** The skills use the running harness's documented delegation capabilities. This package provides one such surface for Pi.
- **Small.** No background servers. Host-provided dependencies only.

## Quick start

Install the package:

```bash
pi install npm:@sassywares/pi-extensions
```

To pin a release, append `@<version>` (`pi install npm:@sassywares/pi-extensions@<version>`), or pin a tag from the repo:

```bash
pi install git:github.com/sassywares/sassy-pi-extensions@v<version>
```

Releases are listed under the repo's tags and on npm.

Or load a checkout in place:

```bash
git clone https://github.com/sassywares/sassy-pi-extensions.git
pi install ./sassy-pi-extensions
```

To use the bundled Sassy roles, follow [Sassy Skills installation](https://github.com/sassywares/sassy-skills#installation), then reload Pi (`/reload`) if needed for skill discovery. Installing the skills delivers the role assets; it does not register them with Pi. In an already configured project, Sassy Setup defaults to a check that inspects roles but never wires them. For additions, use `/skill:sassy-setup mode:init`: Setup previews changes and wires only approved, genuinely missing definitions, never replacing existing or custom roles. Existing users of the separate `sassy-agents` distribution can keep their current definitions, profiles, and links while evaluating the bundle. Don't install a second copy over them or mix the old roster's grounding paths with the bundled workflow.

Reload pi (`/reload`) and confirm:

- `web_search` and `web_fetch` are available to the model.
- The session gets a title after the first assistant turn, and `/title` is registered.
- `/handoff` is registered.
- Check which definition the `subagent` tool resolves from the scope you wired; discovery alone does not confirm the intended role. A project-only role is not visible in the default user scope.

To try the package without changing settings:

```bash
pi -e ./sassy-pi-extensions
```

## Extensions

| Extension | Surface | What it does |
|---|---|---|
| **`auto-title`** | automatic + `/title [text]` | Generates a short session title after the first meaningful turn. `/title` regenerates it; `/title <text>` sets one manually. |
| **`web-search`** | `web_search`, `web_fetch` | Searches the web via Exa and fetches readable page text with local-address protection. |
| **`handoff`** | `/handoff <goal>` | Summarizes the session into a continuation prompt and opens a fresh session with it in the editor for you to submit. |
| **`subagent`** | `subagent` tool | Runs single, parallel, or chained tasks in isolated pi processes and returns compact results. |
| **`modes`** | `alt+m`, `/ask`, `/work`, `/modes`, `--ask` | Ask mode removes the write tools and runs bash under an OS-level read-only sandbox. Work mode is pi as usual. |

### Auto-title

Runs after the first assistant turn that contains text. It builds a small transcript from the opening turns, asks the current model for a 2–6 word title, and writes it with `pi.setSessionName()`.

- Tries once per session. Use `/title` to retry after a provider failure.
- Never overwrites a title you set manually.
- Does not delay the turn; the title arrives when it is ready.
- 15 second timeout, 32 output tokens, low temperature.
- Titles are truncated to 60 characters.

### Web search and fetch

`web_search` uses Exa's public MCP endpoint by default. Set `EXA_API_KEY` to use the direct Exa API instead (higher limits and your own quota).

`web_fetch`:

- Accepts absolute `http(s)` URLs only.
- Follows up to 5 redirects.
- Blocks localhost, private/link-local addresses, and URLs with embedded credentials.
- Accepts HTML and plain text, capped at 2 MB.
- Screens the final URL after redirects, not just the first one.
- Returns readable text, truncated to 50,000 characters (12,000 by default).

### Handoff

`/handoff <goal>` generates a focused prompt for a new session, lets you edit it, then opens that session with the prompt seeded in the editor.

The extension uses the current session's model and the current conversation only. The new session cannot see the old one.

### Subagent

The `subagent` tool spawns a separate `pi` process per invocation, so each task gets its own context window. Three modes:

- **single** — `{ agent, task }`
- **parallel** — `{ tasks: [{ agent, task }, …] }`
- **chain** — `{ chain: [{ agent, task }, …] }`, with `{previous}` replaced by the prior result

Agent definitions are Markdown files under Pi's user agent directory (normally `~/.pi/agent/agents/`) and the nearest project `.pi/agents/`. The tool defaults to `agentScope: "user"`; request `"project"` for project-only discovery or `"both"` to include both. In `both`, a matching project definition takes precedence. That is tool behavior, not permission for Sassy Setup to shadow an existing role; the skills require the intended canonical definition.

When a requested role resolves to a project definition, the tool asks for confirmation only if project confirmation is enabled (the default), the session has a UI, and the project is not trusted. This prompt is not a guarantee of child-process trust or of resolving the intended role; check both separately.

An agent with a `model` pin uses that pin; an unpinned agent with no `profiles:` list inherits the dispatcher's current model and thinking level. The bundled Sassy roles do not declare profiles. An agent you already use may declare `profiles:` instead of a pin. Each profile is a named choice of model and optional thinking level.

For agents that declare profiles, selection takes the first of:

1. The tool call: `{ agent: "worker", task: "…", profile: "anthropic" }`. Individual `tasks[]` and `chain[]` entries accept `profile` too.
2. An environment variable: `PI_SASSY_PROFILE=anthropic`.
3. The effective `sassy.profile` setting (project overrides user), then the default profile name `deepseek`. Keep personal choices out of shared project settings; this setting is not the Sassy Skills guided role-model workflow.

A requested profile missing from a profiled agent is an error naming the profiles it does define; resolution does not fall back to another profile. The individual result can show a launch model and profile label. The label may reflect the dispatch default even for an unpinned role whose model was inherited, so it does not prove a profile supplied the model. Aggregate chain and parallel summaries do not identify a single model.

For bundled Sassy Skills roles, pass the scout's grounding-file path rather than its contents. The [Sassy Skills harness reference](https://github.com/sassywares/sassy-skills/blob/main/skills/sassy-setup/references/harness.md#temp-files) defines the `/tmp/sassywares/grounding/` path, freshness checks, and bounded wait.

Parallel dispatch defaults to two concurrent subagents. A three-worker MiniMax M3.1 Flash batch showed stream stalls and request timeouts under load; DeepSeek Flash was fine with four. Raise the limit with `PI_SUBAGENT_CONCURRENCY` for a DeepSeek-only dispatch.

A watchdog kills a subagent when it emits no output for two minutes, which catches provider streams that hang after a partial response. It is paused while any tool is executing (tracked as the set of in-flight tool call ids from the child's `tool_execution_start` and `tool_execution_end` events, so parallel tool calls count and a turn boundary clears any missed end), because a silent tool such as a long test run is not a hang; while tools run, a separate, much longer ceiling (30 minutes) bounds the tool phase instead, since Pi's bash has no default timeout and tool output does not reset it. Once no tool is running, the full idle window restarts. Completed runs append one JSON line to `~/.pi/agent/subagent-runs.jsonl` with model, profile, thinking level, wall time, model time, tool time, turns, error turns, retries, token usage, cost, and the watchdog outcome (`watchdogKilled`, plus `watchdogPhase`: `idle`, `tool`, or `null`). Use it to compare models instead of reconstructing runs from session files.

### Modes

Two modes, toggled with `alt+m` or `/ask` and `/work`. Ask mode makes it safe to think out loud; work mode is pi as usual.

Ask mode enforces read-only access on two levels:

1. **Toolset.** `edit`, `write`, `codemode`, `subagent`, and any other tool that can change files or run arbitrary code are removed from the model's active toolset, so it never sees them. A `tool_call` gate blocks them anyway, which also covers nested calls made by tools that stay active.
2. **Sandboxed bash.** `read`, `grep`, `find`, `ls`, `bash`, `web_search`, and `web_fetch` stay available, because searching and reading is how the model answers honestly. Every bash command, including `!` input, is wrapped in an OS-level sandbox that denies filesystem writes:
   - macOS: `sandbox-exec` with a `deny file-write*` profile.
   - Linux: `bwrap` with `--ro-bind / /`.

Writes do not fail quietly and they are not matched by pattern. `rm`, `sed -i`, `tee`, `>` redirection, `git checkout`, and a nested `bash -c` all fail at the OS level with `Operation not permitted`, while `git log`, `git diff`, `rg`, and network calls keep working. `/dev` and the temp directory stay writable so ordinary tools behave.

A backend is only trusted after it proves both halves of the contract: reads inside the working directory must succeed **and** a probe write there must fail. A backend that is installed but cannot enforce (for example bubblewrap on a distribution that blocks unprivileged user namespaces) is discarded, and ask mode continues without bash rather than falling back to a command allowlist. The working directory always wins over the temp allowance: if the project itself lives under the temp directory, temp writes are denied too and `/modes` reports `temp dir is read-only`.

`/modes` shows the verdict. The mode badge sits on a footer line of its own, aligned to the right edge: `▶ work`, `⏸ ask · ro(sandbox-exec)`, or `⏸ ask · bash off`. To place it there without reimplementing pi's footer, the extension delegates to pi's own `FooterComponent` and appends the badge line, so directory, session name, token stats, model, and context usage stay exactly as pi renders them. If a future pi release changes what that component reads, the extension restores the native footer and falls back to a left-aligned status line. The shim reads the model and thinking level through getters, so `/model` and `/thinking` changes appear in the footer immediately instead of staying frozen at the values the session started with.

- `--ask` starts a session in ask mode; the mode persists across resume.
- Switching mid-session applies immediately: the toolset is swapped and bash starts or stops being sandboxed. When ask mode is switched off, the model is told once that work mode is active, so it stops repeating an earlier claim that it was in ask mode. Only the newest mode notice is kept in context, and the ask prompt is refreshed on every turn, so a long session does not accumulate stale instructions.
- `shift+tab` is not used, because pi binds it to the thinking level. To match an editor that uses it for modes, bind `app.thinking.cycle` to something else in `~/.pi/agent/keybindings.json` and add a shortcut there.
- Ask mode is a guardrail for local changes, not a jail. Network access stays open, so a command can still change remote state if it holds a credential. Use pi's containerized setup when the boundary has to hold against a hostile model.
- **Windows is unsupported by design.** Ask mode needs an OS-level read-only sandbox that Windows does not offer cheaply, so the extension registers nothing there. `/ask` and `/work` do not exist, and every tool behaves as before.

## Configuration

| Variable | Default | Effect |
|---|---|---|
| `PI_AUTO_TITLE` | unset | Set to `0` to disable automatic titles. `/title` still works. |
| `EXA_API_KEY` | unset | Use the direct Exa API instead of the public Exa MCP endpoint. |
| `PI_MODES_BASH` | `auto` | Set to `off` to skip backend detection. Ask mode then runs without bash. |
| `PI_MODES_ASK_TOOLS` | unset | Comma-separated extra tool names to allow in ask mode. |
| `PI_SASSY_PROFILE` | unset | Profile selection for definitions with `profiles:`. Below the `profile` parameter and above the `sassy.profile` setting. |
| `PI_SUBAGENT_CONCURRENCY` | `2` | Maximum parallel subagent processes. DeepSeek Flash handled 4; MiniMax M3.1 Flash stalled with 3. |
| `PI_SUBAGENT_IDLE_TIMEOUT_MS` | `120000` | Kill a subagent after this many milliseconds with no stdout/stderr events while no tool is executing (a running tool pauses it). Set to `0` to disable. |
| `PI_SUBAGENT_TOOL_TIMEOUT_MS` | `1800000` | Kill a subagent when a tool phase (one or more tools in flight) runs this many milliseconds without finishing. Output during the tool does not reset it. Set to `0` to disable only this ceiling. |
| `PI_SUBAGENT_TELEMETRY` | `~/.pi/agent/subagent-runs.jsonl` | Telemetry JSONL path, or `0`/`off` to disable. |

For existing profiled definitions, see [Subagent](#subagent) for the precedence. The setting cannot pin or change the bundled unprofiled roles.

## Security

Extensions run inside the pi process with the same OS permissions as pi. Review extension source before installing it.

- `web_fetch` is designed for public web pages, not for reaching services on your machine or local network.
- `auto-title` sends a short transcript of the opening turns to the model already selected for the session. Provider terms and data handling apply.
- `/handoff` sends the conversation and your goal to the current model to generate the continuation prompt.
- `subagent` starts additional Pi processes, not an OS sandbox. An explicit `tools:` list is passed to the child; without one, the child gets Pi's default tools, not the caller's selected tool list. The bundled roles rely on instructions unless the running harness applies separate restrictions.
- `modes` ask mode denies local filesystem writes through the OS sandbox described above. It does not restrict network access, so a sandboxed command can still change remote state if it can authenticate. Work mode has no restrictions.
- No credentials are stored by this package. `EXA_API_KEY` is read from the environment at call time.

## Provenance

`handoff` and `subagent` are derived from pi's MIT-licensed examples and documentation, modified for this workflow. See [NOTICE](NOTICE).

## Repository layout

```text
sassy-pi-extensions/
├── extensions/
│   ├── auto-title.ts
│   ├── handoff.ts
│   ├── web-search.ts
│   ├── modes/
│   │   ├── backends.ts
│   │   ├── footer.ts
│   │   └── index.ts
│   └── subagent/
│       ├── agents.ts
│       └── index.ts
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

## Development

This repo is the source of truth for the extensions. Install it locally so pi loads the working tree directly:

```bash
pi install ~/Documents/Workspace/Sassywares/sassy-pi-extensions
```

Local installs are read in place — no copy, no build step. After changing an extension, run `/reload` in pi.

The bundled Sassy role definitions are maintained in [Sassy Skills](https://github.com/sassywares/sassy-skills). For dispatch development, use a disposable agent directory and avoid changing an existing installation.

Do not also keep copies under `~/.pi/agent/extensions/`; pi would load both and register duplicate tools and commands.

Test the package for one invocation without touching settings:

```bash
pi -e ~/Documents/Workspace/Sassywares/sassy-pi-extensions
```

Manual checks after a change:

- `web_search` with and without `EXA_API_KEY`.
- `web_fetch` on a normal page, and on `http://localhost:3000` (must be rejected).
- `/title`, `/title <text>`, and automatic naming with `PI_AUTO_TITLE` unset.
- `PI_AUTO_TITLE=0` starts a session without a generated title.
- `/handoff <goal>` opens an editable prompt.
- `subagent` with a single agent and a chain using `{previous}`. Check user and project lookup in a disposable fixture; check inherited, pinned, and profiled definitions separately.

## Releasing

Publishing uses npm trusted publishing (OIDC). There is no long-lived npm token and no `NPM_TOKEN` secret.

A brand-new package cannot publish its first version through OIDC, because npm's trusted-publisher settings only exist after the package exists. Bootstrap once:

1. `npm login`, then `npm publish --access public` from a clean checkout.
2. On npmjs.com, open the package → **Settings → Trusted publishing → GitHub Actions** and set:
   - organization: `sassywares`
   - repository: `sassy-pi-extensions`
   - workflow filename: `publish.yml`
   - environment: blank
   - allowed actions: enable **npm publish** (do not leave it stage-only)
3. Push a `v<version>` tag. The workflow publishes with OIDC and provenance.

After the bootstrap, releases are automatic: pushing consumer-facing changes to `main` through the Sassywares ship flow runs the internal release script, which bumps the patch version in `package.json`, commits `chore: release v<version>`, and pushes `main` and the tag. A minor, major, or prerelease version (for example `0.5.0-beta.1`) is written into `package.json` by hand in that commit, must be at least the highest `v*` tag on origin, and is tagged as-is by the same script. A prerelease is never auto-bumped: after it is tagged, later consumer-facing changes make the script stop until the next version is hand-set. A prerelease publishes under its own npm dist-tag (see [Model profiles](#model-profiles)). To recover from a failed run, run `bin/release` from a clean `main`; if any step fails, report it rather than continuing.

The workflow skips publishing if the tag's version is already on npm. A new trusted publisher must complete its first OIDC publish within 2 days of configuration, or npm expires it.

## Model profiles

Profiles are optional and declared by an agent, not supplied by the extension or the Sassy Skills bundle. The `deepseek` default is a **profile name**. It affects model selection only when the definition offers profiles; it does not select a provider for unpinned bundled roles. A missing named profile is an error, not a fallback. A native `model` pin and a `profiles:` list are mutually exclusive. There is no current supported provider-specific release or branch. The historical npm `anthropic` dist-tag remains published but is not a supported or current install path.

Prereleases still get their own channel: the workflow derives the npm dist-tag from the version, so `0.4.0-beta.1` publishes under `beta` and never becomes `latest`.

## Repository maintenance

- Commit changes under `extensions/`, and update `README.md` in the same commit when behavior or configuration changes.
- Releases are tagged `v<version>` by the release script, so installs can pin a ref. See [Releasing](#releasing) and [Model profiles](#model-profiles).
- Do not edit `version` in `package.json` for a patch release; the script bumps it. Hand-edit it only for a minor, major, or prerelease.
- `AGENTS.md` documents the workflow for agents working on this repo.
- `CONCEPTS.md` holds the vocabulary.
