# Pi Extensions — Concepts

## Package

A pi package is an ordinary directory or npm package with a `package.json`. Pi reads the `pi` manifest and loads the resources it names. This repo exposes extensions. The `pi-package` keyword makes it eligible for the pi.dev gallery.

## Extension

A TypeScript module with a default export that receives `ExtensionAPI`. Pi loads it inside the pi process. An extension can register tools, commands, event handlers, providers, and UI. Here, each file under `extensions/` is one extension; `subagent/` is a directory with an `index.ts` entry point.

## Host-provided dependency

A package that pi supplies to extensions at runtime: `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, `@earendil-works/pi-agent-core`, `@earendil-works/pi-tui`, and `typebox`. These belong in `peerDependencies`, never in `dependencies`.

## Session name

The title pi stores for a session. It appears in the session picker, the footer, and the terminal title. `/name` sets it manually; `pi.setSessionName()` sets it from an extension.

## Auto-title

The `auto-title` extension. After the first assistant turn with text, it generates a short title once per session and writes it as the session name. It never overwrites a manual name. `/title` regenerates; `/title <text>` sets one directly. `PI_AUTO_TITLE=0` disables the automatic pass only.

## Exa MCP

Exa's public, keyless search endpoint (`https://mcp.exa.ai/mcp`). The default provider for `web_search`. Free tier, shared rate limits.

## Exa API

Exa's direct search API (`https://api.exa.ai/search`). Used when `EXA_API_KEY` is set. Your own quota and key.

## Public URL guard

The `web_fetch` rule set that refuses localhost, private and link-local addresses, and URLs with embedded credentials. It checks the initial URL and every redirect target. The intent is public web pages only — not services on the user's machine or local network.

## Readable text

What `web_fetch` returns: HTML converted to plain text with the title extracted, or plain text normalized. Responses are capped at 2 MB and truncated to the requested character limit.

## Handoff

The Pi `handoff` extension. `/handoff <goal>` asks the current model for a self-contained continuation prompt, lets the user edit it, and opens a new session with it in the editor for manual submission. Mode-like text is part of the goal, not a command option. This is separate from the Sassy Skills handoff workflow.

## Subagent

The `subagent` tool. It spawns a separate `pi` process per task so each task gets an isolated context window. Modes are single, parallel, and chain. A chain replaces `{previous}` with the prior task's result.

## Background dispatch

A TUI subagent dispatch that returns a job ID after authorization and delivers one eventual outcome to its owning chat. Jobs share a session concurrency budget and do not persist across sessions. Explicit foreground and non-interactive dispatches wait for results inline. Running workers remain unrestricted when the main chat enters Ask mode; queued launches pause.

## Worker monitor

The TUI's session-scoped view of individual queued, running, and finished subagent workers. Each has its own ID, activity, reported token totals, and transcript; cancellation targets one live worker. The live widget shows and directly selects only queued and running workers, while `/agents` includes finished workers until the session resets. A selection retains its worker identity if that worker finishes.

## Worker steering

A message sent to one ready running TUI worker through RPC, from its conversation or the `subagent` tool using its full ID or an unambiguous prefix of at least eight characters. Ask mode refuses steering. A queued or handled response is not proof the worker acted on the message; queued and finished workers cannot be targeted.

## Idle watchdog

The timer that kills a subagent child after `PI_SUBAGENT_IDLE_TIMEOUT_MS` (default two minutes) of no output, to catch hung model or streaming phases. It is paused while any tool call is in flight (tracked by tool call id, cleared at each turn end); a separate tool ceiling (`PI_SUBAGENT_TOOL_TIMEOUT_MS`, default 30 minutes, not reset by tool output) bounds that phase instead, because Pi's bash has no default timeout. When the last tool ends, the full idle window restarts.

## Agent

A Markdown file with `name` and `description` frontmatter, plus optional `tools`, `model`, `profiles`, and `thinking`. The body is the system prompt. Agents are discovered from Pi's user agent directory and the nearest project `.pi/agents/`. A definition's instructions do not enforce its tool permissions.

## Agent scope

Where the `subagent` tool looks for agents: `user` (the default), `project`, or `both`. In `both`, project agents take precedence over user agents with the same name. That lookup order does not authorize setup to add a competing definition.

## Profile

A named model choice an agent can declare in frontmatter instead of a pin. For a profiled agent, the dispatch selects a profile that supplies the model and optional thinking level. The extension never falls back when that named profile is missing. Unpinned agents without profiles normally inherit the dispatcher's current model and thinking level.

## Pinkshift child routing

With an active Pinkshift Auto parent, an unpinned worker inherits provider limits and the shared classifier budget instead of a model or thinking level. The child routes independently. A pin or selected profile still fixes an exact permitted physical model. The temporary virtual launch ID is not the model that answered.

## Roster

The five roles bundled with [Sassy Skills](https://github.com/sassywares/sassy-skills): `scout`, `worker`, `reviewer`, `simplifier`, and `validator`. The skills ship the assets, setup offers missing native definitions, and this package can dispatch a registered definition.

## Grounding brief

For bundled Sassy roles, a shared file under `/tmp/sassywares/grounding/`, written by scout and passed by path to downstream roles. Use the [Sassy Skills harness contract](https://github.com/sassywares/sassy-skills/blob/main/skills/sassy-setup/references/harness.md#temp-files) to validate freshness rather than reading a legacy path.

## Upstream derivation

`handoff` and `subagent` are modified versions of pi's MIT-licensed examples and documentation. `NOTICE` records the attribution; `LICENSE` covers this repository.

## Pi login profile

The login directory of the running Pi process, shown on the first footer row with `pi-profiles`. Unlike a subagent model profile, it identifies a credential store, not a model choice. `/profiles` inspects stored provider metadata without checking credentials or changing the active login.

## Context pressure

The current context tokens as a percentage of the full context window. A single-space gap on the footer bar marks the effective enabled auto-compaction threshold when valid and space permits. It is not provider allowance or cumulative session usage.

## Pinkshift route label

The optional second-row model label for a matching virtual selection. It shows the physical target and effective thinking level, with the provider inside parentheses for general routing and after `pinkshift/` for provider-scoped routing. It is not an account identity or a source of provider allowance.

## Provider allowance

A provider-reported consumption window or remaining balance for the active account, distinct from context pressure. The footer prefers the shortest available window; unsupported or unavailable data is omitted.
