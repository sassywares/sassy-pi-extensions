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
  - [Usage](#usage)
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
| **`subagent`** | `subagent` tool, `/agents`, `/background [id]`, Ctrl+Shift+B | Runs single, parallel, or chained tasks in isolated pi processes and returns compact results. |
| **`modes`** | `alt+m`, `/ask`, `/work`, `/modes`, `--ask` | Ask mode removes the write tools and runs bash under an OS-level read-only sandbox. Work mode is pi as usual. |
| **`usage`** | TUI footer, `/profiles` | Shows session and provider usage. With `pi-profiles`, shows the active login profile and lets you inspect stored providers. |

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

The extension uses the current session's model and the current conversation only. The new session cannot see the old one. For a plan and phase, the generation instructions preserve single-phase versus remaining-work intent, ask for clarification when ambiguous, and condition any skill suggestion on its availability in the target session. A single-phase `sassy-work` suggestion uses `mode:phase phase:<n>`; without the skill, the prompt should give a standalone plan-and-phase instruction. Review the generated prompt before submitting it; model output is not guaranteed.

### Subagent

The `subagent` tool spawns a separate `pi` process per invocation, so each task gets its own context window. Three modes:

- **single** — `{ agent, task }`
- **parallel** — `{ tasks: [{ agent, task }, …] }`
- **chain** — `{ chain: [{ agent, task }, …] }`, with `{previous}` replaced by the prior result

Agent definitions are Markdown files under Pi's user agent directory (normally `~/.pi/agent/agents/`) and the nearest project `.pi/agents/`. The tool defaults to `agentScope: "user"`; request `"project"` for project-only discovery or `"both"` to include both. In `both`, a matching project definition takes precedence. That is tool behavior, not permission for Sassy Setup to shadow an existing role; the skills require the intended canonical definition.

When a requested role resolves to a project definition, the tool asks for confirmation only if project confirmation is enabled (the default), the session has a UI, and the project is not trusted. This prompt is not a guarantee of child-process trust or of resolving the intended role; check both separately.

An agent with a `model` pin uses that pin; an unpinned agent with no `profiles:` list normally inherits the dispatcher's current model and thinking level. The bundled Sassy roles do not declare profiles. An agent you already use may declare `profiles:` instead of a pin. Each profile is a named choice of model and optional thinking level.

**Optional Pinkshift routing.** With a compatible Pinkshift Auto selection, unpinned workers choose their own physical model and thinking level inside the parent’s permitted provider scope. They share its classifier budget, even in background jobs. Exact physical pins and resolved profiles are checked before launch and in the child. An excluded, unavailable, incompatible or oversized target fails instead of switching models. A pin without a thinking level uses Pi’s physical model override, then the child default. If a worker has not exited after 15 seconds of shutdown, the host reports a possible orphan PID and keeps its budget lease until exit. Look for the answering provider/model in each worker’s result or monitor row. Without Pinkshift, or with a manually selected physical parent, normal inheritance is unchanged.

For agents that declare profiles, selection takes the first of:

1. The tool call: `{ agent: "worker", task: "…", profile: "anthropic" }`. Individual `tasks[]` and `chain[]` entries accept `profile` too.
2. An environment variable: `PI_SASSY_PROFILE=anthropic`.
3. The effective `sassy.profile` setting (project overrides user), then the default profile name `deepseek`. Keep personal choices out of shared project settings; this setting is not the Sassy Skills guided role-model workflow.

A requested profile missing from a profiled agent is an error naming the profiles it does define; resolution does not fall back to another profile. The individual result can show a launch model and profile label. The label may reflect the dispatch default even for an unpinned role whose model was inherited, so it does not prove a profile supplied the model. Aggregate chain and parallel summaries do not identify a single model.

For bundled Sassy Skills roles, pass the scout's grounding-file path rather than its contents. The [Sassy Skills harness reference](https://github.com/sassywares/sassy-skills/blob/main/skills/sassy-setup/references/harness.md#temp-files) defines the `/tmp/sassywares/grounding/` path, freshness checks, and bounded wait.

In the interactive TUI, dispatches default to background: after validation and authorization the tool returns a job ID, and one eventual outcome is delivered to the originating chat. Yield without polling and wait for successful completion before dependent work. Set `background: false` to wait inline; non-interactive callers always wait inline. While an interactive foreground run is active, its normal subagent block's title row shows `[Ctrl+B] Send to background`. The physical shortcut Ctrl+Shift+B moves that same run to the background and returns an acknowledgement; `/background` is the fallback if the terminal cannot distinguish that shortcut from Ctrl+B. Both select the most recently started applicable foreground dispatch; `/background <id>` targets a specific dispatch using its job ID (or prefix), found in the worker monitor's conversation view by toggling IDs with `i`. The eventual outcome arrives once in the originating chat. Transfer is unavailable after completion or caller cancellation. Parallel results are aggregated once, and a chain stops on failure.

In the TUI, a compact live monitor above the editor is headed `Sub-agents • n running` (and shows the queued count when applicable), status glyphs, worker roles, task excerpts when space permits, the effective lowercase model ID when known (including the provider for Pinkshift workers), elapsed time, and cumulative reported input/output tokens. The model also appears in the worker conversation and is omitted first when space is tight; child-reported identity takes precedence over the resolved selection. Running workers show a static accent ● in the widget and inspection views, including during tool use; queued or held workers show a muted ○. Elapsed time starts when the child is allowed to launch, excluding queueing and any pre-launch Ask hold, and freezes on completion. Queued workers show no elapsed time; workers cancelled before launch show no elapsed time or token counts. IDs and activity are kept out of the widget. With an empty editor and no autocomplete capture, press Down to select the first live row directly in the widget. Use Up/Down to select, Enter to open that worker's wrapped transcript, Up/Down to scroll visual lines, and Esc to return directly to chat. The widget is hidden while a worker view is open. Inspection separates the worker header, transcript and contextual controls with spacing and subtle rules when height permits; short terminals use a compact layout. `/agents` opens the session list, including finished workers. In either selection view, `x` then `y` cancels the selected queued or running worker; `n` or Esc declines. A worker finishing during selection or confirmation never retargets another worker. Workers of the same role are distinguished by ID. The monitor, transcript history, and per-worker scroll positions are session-scoped and not persisted; token counts depend on child-reported usage. Plain Ctrl+B is not intercepted. The editor hook composes the editor installed at session start, but an extension that replaces the editor afterward must compose the existing factory itself; `/agents` remains available. Editors that do not expose focus or viewport capture cannot communicate those states to the hook.

Steer a ready running worker from its conversation with `s`, type a message and press Enter; Esc cancels the composer. Alternatively call `subagent` with `{ steer: "<worker ID>", message: "…" }` and no dispatch parameters. Use the full ID or an unambiguous prefix of at least eight characters; ambiguous prefixes are rejected. IDs are in the acknowledgement and can be shown or hidden with `i` in a monitor conversation, including later chain steps. In a conversation, Tab selects a tool, Enter expands or collapses it, Up/Down scroll, `x` requests cancellation, and Esc returns directly to chat. A starting worker reports that it is not ready; a queued, finished, missing, or non-steerable worker is rejected. Ask mode refuses steering, including through the UI. A successful response means the message was queued or handled, not that the worker acted on it; inspect the eventual result. The conversation shows queued steering as applying after current tool calls and removes that notice when a user message enters the worker loop or the worker finishes. That event is not proof of execution, and uncorrelated user messages can clear the notice early. Steering cannot force a tool to stop or guarantee delivery at a completion boundary.

TUI workers, including foreground workers, use Pi RPC; non-interactive workers use JSON print mode and cannot be steered. RPC startup and steering can fail or time out, and child extension UI requests requiring a response are cancelled rather than presented in the parent. Workers require compatible Pi RPC support; no interactive child dialog is forwarded.

The session shares a FIFO concurrency budget of three child processes across dispatches; excess work queues. `PI_SUBAGENT_CONCURRENCY` changes the limit; parallel batches remain limited to eight tasks. Provider capacity varies. Session switches and forks warn when work is live where confirmation is available; shutdown cancels queued and running work and suppresses late delivery to another session. Jobs do not persist across sessions.

A watchdog kills a subagent when it emits no output for two minutes, which catches provider streams that hang after a partial response. It is paused while any tool is executing (tracked as the set of in-flight tool call ids from the child's `tool_execution_start` and `tool_execution_end` events, so parallel tool calls count and a turn boundary clears any missed end), because a silent tool such as a long test run is not a hang; while tools run, a separate, much longer ceiling (30 minutes) bounds the tool phase instead, since Pi's bash has no default timeout and tool output does not reset it. Once no tool is running, the full idle window restarts. On cancellation or watchdog termination, POSIX cleanup snapshots descendants before signalling them and the child process group, then sends a bounded delayed kill; Windows uses `taskkill /T /F`. Cleanup is best-effort and cannot catch descendants created after the snapshot. Completed runs append one JSON line to `~/.pi/agent/subagent-runs.jsonl` with model, profile, thinking level, wall time, model time, tool time, turns, error turns, retries, token usage, cost, and the watchdog outcome (`watchdogKilled`, plus `watchdogPhase`: `idle`, `tool`, or `null`). Use it to compare models instead of reconstructing runs from session files.

### Modes

Two modes, toggled with `alt+m` or `/ask` and `/work`. Ask mode restricts the main chat; work mode is pi as usual. Already running subagents are not sandboxed or stopped and may still modify files. New launches are blocked even if `subagent` is configured as an extra Ask tool; queued work waits for Work mode. The UI and model context warn when work is live.

Ask mode enforces read-only access on two levels:

1. **Toolset.** `edit`, `write`, `codemode`, `subagent`, and any other tool that can change files or run arbitrary code are removed from the model's active toolset, so it never sees them. A `tool_call` gate blocks them anyway, which also covers nested calls made by tools that stay active.
2. **Sandboxed bash.** `read`, `grep`, `find`, `ls`, `bash`, `web_search`, and `web_fetch` stay available, because searching and reading is how the model answers honestly. Every bash command, including `!` input, is wrapped in an OS-level sandbox that denies filesystem writes:
   - macOS: `sandbox-exec` with a `deny file-write*` profile.
   - Linux: `bwrap` with `--ro-bind / /`.

Writes do not fail quietly and they are not matched by pattern. `rm`, `sed -i`, `tee`, `>` redirection, `git checkout`, and a nested `bash -c` all fail at the OS level with `Operation not permitted`, while `git log`, `git diff`, `rg`, and network calls keep working. `/dev` and the temp directory stay writable so ordinary tools behave.

A backend is only trusted after it proves both halves of the contract: reads inside the working directory must succeed **and** a probe write there must fail. A backend that is installed but cannot enforce (for example bubblewrap on a distribution that blocks unprivileged user namespaces) is discarded, and ask mode continues without bash rather than falling back to a command allowlist. The working directory always wins over the temp allowance: if the project itself lives under the temp directory, temp writes are denied too and `/modes` reports `temp dir is read-only`.

`/modes` shows the sandbox verdict. The [usage footer](#usage) displays the current mode.

- `--ask` starts a session in ask mode; the mode persists across resume.
- Switching mid-session applies immediately: the toolset is swapped and bash starts or stops being sandboxed. When ask mode is switched off, the model is told once that work mode is active, so it stops repeating an earlier claim that it was in ask mode. Only the newest mode notice is kept in context, and the ask prompt is refreshed on every turn, so a long session does not accumulate stale instructions.
- `shift+tab` is not used, because pi binds it to the thinking level. To match an editor that uses it for modes, bind `app.thinking.cycle` to something else in `~/.pi/agent/keybindings.json` and add a shortcut there.
- Ask mode is a guardrail for local changes, not a jail. Network access stays open, so a command can still change remote state if it holds a credential. Use pi's containerized setup when the boundary has to hold against a hostile model.
- **Windows is unsupported by design.** Ask mode needs an OS-level read-only sandbox that Windows does not offer cheaply, so the extension registers nothing there. `/ask` and `/work` do not exist, and every tool behaves as before.

### Usage

The shared usage footer shows location, session statistics and model, then context pressure and the current mode. The location abbreviates the home directory and its descendants with `~`, matching Pi's native footer. Its three main rows use the theme's monochrome `dim` style for readability. Context pressure shows usage as a percentage of the full model context window, without a raw token pair; a single-space gap marks the effective enabled auto-compaction threshold (including model overrides and the default reserve) when valid and space permits. Unknown usage is shown as `ctx ?`. The bar drops out on narrow terminals, and other extension statuses remain visible. When available, the row also shows the shortest provider allowance window (weekly if that is all that is reported), or a DeepSeek balance. Reset countdowns show time remaining: rounded-up minutes below one hour, whole hours from one hour to under 24 hours, and whole days from 24 hours. The countdown disappears before bars shrink as space narrows. If rendering fails, Pi's native footer is restored and the mode remains in its status line.

**Optional Pinkshift labels.** With a compatible Pinkshift router, Usage replaces the model label on the second row with, for example, `pinkshift (openai-codex/gpt-6.3-astra) • high` for general routing or `pinkshift/deepseek (deepseek-flash) • medium` for a provider-scoped route. This does not change the selected model, account, or allowance requests.

Usage listens for `pinkshift:selection` with `{ scope, virtualProvider, virtualModel, provider, model, thinkingLevel }`. The virtual provider and model ID must match the active Pi virtual entry. The scope is `"general"` or `"provider"`; the remaining fields describe the physical provider, model ID and effective thinking level. Usage ignores malformed, mismatched and older three-field events. Without a matching event the standard label remains. A `null` event, model or thinking change, tree navigation or session reset clears the label. Pinkshift is not required.

Other extensions can synchronously request context data with `pi.events.emit("usage:context", { reply: (data) => { /* data or undefined */ } })`; data contains `tokens`, `limit`, and `percent` (the existing effective-threshold-based fields), plus `window`, `windowPercent` (full-window usage), and `compactionThreshold` (the interior threshold as a fraction of the window, or `null` when disabled or invalid). Unknown token usage and percentages are `null`. This event remains context-only. For provider allowance, use `pi.events.emit("usage:allowance", { reply: (data) => { /* data or undefined */ } })`. Its sanitized, live data is either `{ kind: "windows", windows: [{ minutes, usedPercent, resetAt? }] }` (reset time in Unix milliseconds) or `{ kind: "balance", amount, currency }`; it contains no credentials or account identifiers. Unavailable, invalid or expired allowance is `undefined`.

Allowance acquisition runs only while the live TUI footer is active. Credentials are re-resolved on activity and model changes; account-scoped data is cleared while identity is checked. Codex and Anthropic response headers are used when available, but ambiguous passive responses are omitted; WebSocket responses may not expose headers. For Codex OAuth on the official endpoint, a background GET to ChatGPT usage provides a fallback when live windows are unavailable. DeepSeek uses a background GET to its official balance endpoint on activation and activity. Anthropic has no active fallback; unsupported providers and multiple DeepSeek currencies are silently omitted. Requests are deduplicated, time-limited and cooled down; a valid `Retry-After` on HTTP 429 can extend the cooldown. There is no idle network polling: countdowns update locally. Cached data is scoped to the active account and expires after five minutes.

**Optional Pi login profiles.** With `~/.sassywares/pi-profiles/bin/pi-profiles` installed and executable, row one shows the active login name at the right edge. Pi's running agent directory determines the name: `~/.pi/agent` is `default`, `~/.sassywares/pi-profiles/profiles/NAME` is `NAME`, and external directories show `custom directory` (distinct from a profile named `custom`). Usage compares directory identities at startup, so aliases left by migration and alternate case on case-insensitive filesystems refer to the same login. The name is omitted rather than shortened when space runs out. Changing projects or selecting a subagent model profile does not change this login.

`PI_PROFILES_STATE_DIR` relocates both `bin/pi-profiles` and `profiles/NAME`. Without an override, Usage uses the old `~/.pi/profiles-bin/pi-profiles` helper only if the default state directory is absent. Installing the new helper alone doesn't move logins: before migration and after rollback, `~/.pi/profiles.json` with no new config or profiles selects `~/.pi/profiles/NAME` even with the new helper. After migration, the old profiles path links to the new directories. A missing or unusable helper leaves the footer unchanged.

In the TUI, `/profiles` shows each registered profile with its stored providers and their authentication methods (OAuth, API key or unknown). The running login is marked `active` on the right. A ✓ means the provider is stored, not that its credentials are valid or unexpired. Empty and unavailable stores are shown separately. Long entries wrap. Use Up/Down to scroll and Esc to close. External directories are not inspected. A nested or unregistered directory under the selected profiles directory is not an external override: the helper rejects it and the command reports status unavailable. The panel cannot switch profiles.

If several agent directories share a symlinked `settings.json`, use a home-relative (`~/…`) or absolute path for a local package. Pi resolves relative package paths from each **agent directory**, not the symlink target.

## Configuration

| Variable | Default | Effect |
|---|---|---|
| `PI_AUTO_TITLE` | unset | Set to `0` to disable automatic titles. `/title` still works. |
| `EXA_API_KEY` | unset | Use the direct Exa API instead of the public Exa MCP endpoint. |
| `PI_MODES_BASH` | `auto` | Set to `off` to skip backend detection. Ask mode then runs without bash. |
| `PI_MODES_ASK_TOOLS` | unset | Comma-separated extra tool names to allow in ask mode. |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | Pi’s agent directory (`--agent-dir` takes precedence). Usage reads Pi’s effective directory for the login name and pins it for `/profiles`. |
| `PI_PROFILES_STATE_DIR` | `~/.sassywares/pi-profiles` | Optional pi-profiles state directory. Use an absolute path or `~/…`, without colons or `..` components. Empty means default; invalid paths disable the integration. A nonempty override disables legacy fallback. |
| `PI_SASSY_PROFILE` | unset | Profile selection for definitions with `profiles:`. Below the `profile` parameter and above the `sassy.profile` setting. |
| `PI_SUBAGENT_CONCURRENCY` | `3` | Maximum concurrent subagent processes shared across the session; excess tasks queue. |
| `PI_SUBAGENT_IDLE_TIMEOUT_MS` | `120000` | Kill a subagent after this many milliseconds with no stdout/stderr events while no tool is executing (a running tool pauses it). Set to `0` to disable. |
| `PI_SUBAGENT_TOOL_TIMEOUT_MS` | `1800000` | Kill a subagent when a tool phase (one or more tools in flight) runs this many milliseconds without finishing. Output during the tool does not reset it. Set to `0` to disable only this ceiling. |
| `PINKSHIFT_DELEGATION_CONTEXT` | unset | Internal child-only routing scope, launch data and shared budget handle from Pinkshift. Do not configure manually. Delegated launches omit inherited `PI_MODEL` and `PI_REASONING_LEVEL`. Ordinary launches remove stale `PINKSHIFT_DELEGATION_CONTEXT`. |
| `PI_SUBAGENT_TELEMETRY` | `~/.pi/agent/subagent-runs.jsonl` | Telemetry JSONL path, or `0`/`off` to disable. |

For existing profiled definitions, see [Subagent](#subagent) for the precedence. The setting cannot pin or change the bundled unprofiled roles.

## Security

Extensions run inside the pi process with the same OS permissions as pi. Review extension source before installing it.

- `web_fetch` is designed for public web pages, not for reaching services on your machine or local network.
- `auto-title` sends a short transcript of the opening turns to the model already selected for the session. Provider terms and data handling apply.
- `/handoff` sends the conversation and your goal to the current model to generate the continuation prompt.
- `subagent` starts additional Pi processes, not an OS sandbox. An explicit `tools:` list is passed to the child; without one, the child gets Pi's default tools, not the caller's selected tool list. The bundled roles rely on instructions unless the running harness applies separate restrictions.
- A participating Pinkshift router supplies its own absolute extension path via the trusted Pi event bus. The host explicitly loads that file in the worker, even for a temporary parent `-e` load. It does not forward arbitrary parent extensions. Only load trusted extensions and run trusted agents; the child environment and temporary budget pool are not a sandbox.
- `modes` ask mode denies main-chat local filesystem writes through the OS sandbox described above. Previously started subagents remain unrestricted and can still write; queued launches are paused. It does not restrict network access, so a sandboxed command can still change remote state if it can authenticate. Work mode has no restrictions.
- Usage requests use the active provider credential only against its fixed official endpoint, reject redirects, and keep credentials and cached data in memory only. Codex GET is skipped when an HTTP(S) or ALL proxy environment variable is set. Usage failures never block the session.
- Only an explicit `/profiles` runs the selected installation's `bin/pi-profiles status --json` (or the legacy helper above), without a shell or a PATH search. Trust the installation and any `PI_PROFILES_STATE_DIR` override before using the command. Usage passes only HOME, a fixed PATH, Pi's effective `PI_CODING_AGENT_DIR` and the expanded state override when set. The helper inspects local stores; Usage displays only validated profile names, provider IDs and authentication methods. It never prints raw helper output or errors. The login label needs no credential read or subprocess.
- No credentials are stored by this package. `EXA_API_KEY` is read from the environment at call time.

## Provenance

`handoff` and `subagent` are derived from pi's MIT-licensed examples and documentation, modified for this workflow. Changes to `subagent` include optional Pinkshift child routing, scoped pins and shared budget leases. See [NOTICE](NOTICE).

## Repository layout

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

- With a disposable `pi-profiles` setup, check the full right-aligned login name (or no name at narrow widths), all stored providers and methods grouped under their profiles on opening `/profiles`, scrolling in a short terminal and Esc to close. Confirm a default process in a routed project still says `default` and a missing helper leaves the footer unchanged.
- Compare Codex and Anthropic reported windows and reset countdowns, including weekly-only and narrow widths; compare DeepSeek balance and currency. Switch accounts and providers during refresh, and check failed or expired data disappears without warnings or idle requests.

- `web_search` with and without `EXA_API_KEY`.
- `web_fetch` on a normal page, and on `http://localhost:3000` (must be rejected).
- `/title`, `/title <text>`, and automatic naming with `PI_AUTO_TITLE` unset.
- `PI_AUTO_TITLE=0` starts a session without a generated title.
- `/handoff <goal>` opens an editable prompt without submitting it. Check single-phase, remaining-work and ambiguous plan goals, including a target without `sassy-work`.
- `subagent` with a single agent and a chain using `{previous}`. Check user and project lookup in a disposable fixture; check inherited, pinned, and profiled definitions separately.
- With two running workers, open each conversation, use `s` and Enter to steer only the selected worker; verify Esc cancels, Ask refuses steering, and queued and finished workers reject it. Confirm acknowledgement does not guarantee action.
- Start a long background worker, chat and interrupt an unrelated response, then verify its outcome arrives once. Check shared concurrency and queueing, inline and print results, and session-switch cancellation. Transfer an explicit foreground run with Ctrl+Shift+B where the terminal distinguishes it, and separately with `/background`; verify the same worker completes once, including when the caller is interrupted after transfer. Enter Ask while work runs: verify the warning, blocked launches, paused queue and continuing worker; return to Work to resume.
- Inspect concurrent same-role workers in the monitor; cancel one queued and one running worker and verify siblings finish. Check status and per-worker usage, transcript scrolling, finished rows via `/agents`, draft and focus preservation, and unchanged Ctrl+B behavior.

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

Under Pinkshift, use an exact `provider/model-id` in a pin or selected profile and an optional separate `thinking` field. A bare model pattern is not a scoped pin. Unpinned definitions are routed independently; no profile needs to be added or removed by the extension.

Prereleases still get their own channel: the workflow derives the npm dist-tag from the version, so `0.4.0-beta.1` publishes under `beta` and never becomes `latest`.

## Repository maintenance

- Commit changes under `extensions/`, and update `README.md` in the same commit when behavior or configuration changes.
- Releases are tagged `v<version>` by the release script, so installs can pin a ref. See [Releasing](#releasing) and [Model profiles](#model-profiles).
- Do not edit `version` in `package.json` for a patch release; the script bumps it. Hand-edit it only for a minor, major, or prerelease.
- `AGENTS.md` documents the workflow for agents working on this repo.
- `CONCEPTS.md` holds the vocabulary.
