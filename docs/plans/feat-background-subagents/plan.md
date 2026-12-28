---
type: feat
status: active
created: 2026-12-28
updated: 2026-12-28
---

# Background subagents

## Intent
Keep Pi's main chat responsive while delegated work and the commands running inside it continue. Asking the main agent a question must not require aborting or restarting a worker.

## Decisions
- D1: Extend our existing `subagent` tool rather than install a second delegation system. Keep child processes and the Sassy role definitions and profiles (user-approved following the extension comparison; `extensions/subagent/agents.ts:97–127`).
- D2: Give background work its own cancellation lifetime and report completion to the originating main chat without polling. The existing child process is already isolated; awaiting it and forwarding the parent's signal are what block chat and cancel the worker (user-approved; `extensions/subagent/index.ts:446–453,590–605,790–810,870–891,910–930`).

- D3: Background by default, not opt-in or controlled by a global setting. The main agent remains available and resumes dependent work automatically on actual completion, never merely on receipt of a job ID (user-directed, option 1).

- D4: Include P1–P4: background dispatch, live status and cancellation, Ctrl+Shift+B handoff and RPC steering. This release should let the user talk to the main agent and redirect a worker without restarting it (user-directed, scope option 1).

- D5: Jobs belong to the originating session, not a persistent process manager. Survive chat and main-turn interruptions; warn before a session change when possible. On session replacement, reload or exit, stop queued and running work and suppress late deliveries to any new session (user-directed, lifetime option 1). No cross-session reconnect or job persistence.

- D6: Entering Ask mode makes the main agent read-only without interrupting running workers. Warn that they can still modify files. Block new launches and steering while in Ask mode (user-directed, Ask mode option 1; `extensions/modes/index.ts:114–142`).

- D7: Default to three concurrently running background subagents per main session, not two. Count individual children across dispatches, not job IDs or the main chat. Keep `PI_SUBAGENT_CONCURRENCY` configurable; queue excess work (user-directed; the old limit is per parallel batch at `extensions/subagent/index.ts:47,870`).
- D8: Detaching and returning must be seamless. Keep the same worker identity, progress and context visible across transitions; never leave the user uncertain which conversation is active or how to return (user-directed).

- D9: Use sketch A, a compact live list directly above the editor. Each row shows status, role, current activity, cumulative ↑ input and ↓ output tokens, then elapsed time. Use the existing usage counters and compact number formatting (`extensions/subagent/index.ts:119–142,542–543`). Include the running count and `↓ inspect · /agents` hint (user-directed over B and C).
- D12 (R04): The approved compact sketch A supersedes D9’s “current activity” field with a short, dim, truncated original task excerpt. Use a `Sub-agents` heading, running count and `↓ inspect · /agents` hint. Each row shows a theme-accented status glyph, role, muted excerpt, then right-aligned cumulative ↑ input, ↓ output and elapsed time. Hide the excerpt first at narrow widths; omit IDs, repeated status labels and tools from the live widget.
- D13 (R06): Conversation-first inspection (A) shows only the selected worker, hiding the widget. Keep the role, status, usage and time in a fixed header and contextual controls in a fixed footer. Separate the task, Markdown conversation and tool events with spacing and subtle dividers. Summarize successful tools, expand individual results on demand, and surface failures immediately. Use Pi theme colours; keep IDs out of normal view. Preserve scroll, drafts, steering, cancellation and Esc back to main.
- D14 (R09): Animate active sub-agent indicators with a rotating arc at about 100 ms per frame while visible. Queued indicators remain static.
- D15 (R11): On the right before metrics, show the effective model as a muted lowercase ID without provider prefix (e.g. `gpt-6.3-astra`) in both the widget and inspection. Omit the model column first on narrow displays; do not invent unresolved names.
- D16 (R13): Keep the truncated task’s ellipsis the same dim colour as its description.
- D17 (R14): Use foreground notice A: left-aligned `Foreground sub-agent · role · lowercase-model` (model when known) and a highlighted `[Ctrl+B] Send to background` action aligned to the right edge of Pi’s padded content area. Fall back to a right-aligned second line on narrow terminals. No prompt, IDs or extra commands. Capital B implies Shift in the label; D10’s physical binding is unchanged.
- D18 (R15): Use a bullet with one space on each side between the widget heading and the running count: `Sub-agents • 1 running`.
- D19 (R16): Option A supersedes D14’s rotating arc: show a solid `●` with a gentle theme-accent brightness pulse for running workers in the widget and inspection. Keep queued `○` still, animate only while visible, and leave Pi’s own indicator unchanged.
- D20 (R16, final choice): Supersedes D19’s pulse before implementation. Use static theme-accent `●` for running and dim hollow `○` for queued or held workers. No animation or pulsing in the sub-agent widget or inspection. Pi’s own working indicator is unchanged.
- D21 (R17): Supersedes D17’s metadata-only foreground notice. Reuse the standard subagent tool block, preserving the normal title, task preview, output and expansion behavior. Only while a dispatch is foregrounded, align `[Ctrl+B] Send to background` at the right of its title, wrapping the action below the title if necessary. Remove the action on handoff or completion; no separate notification. Keep D10’s actual shortcut unchanged.
- D10: Use Ctrl+Shift+B for foreground handoff; never intercept plain Ctrl+B. The user's tmux prefix is Ctrl+B. Only a distinct modified key event is eligible, not a guessed Shift from a legacy control byte (user-directed; Pi 1.11 `docs/tmux.md:13–22`).

- D11: From an empty editor ↓ selects the live list, ↑/↓ navigates, Enter opens the selected conversation, and Esc returns to main. `/agents` exposes running and finished workers. Preserve drafts and scroll positions, including when a worker finishes while being viewed. Viewing a worker does not re-block the main agent. Ctrl+Shift+B is handoff only, not a view toggle (user-approved navigation).

## Constraints
- Keep single, parallel and `{previous}` chain semantics, project trust checks, profile errors, idle and tool watchdogs, concurrency safeguards and telemetry (`README.md:116–140`, `CONCEPTS.md:39–57`). Starting work is not evidence that it succeeded.
- Ask mode blocks new subagent launches (`extensions/modes/index.ts:22–23,176–197`). Ctrl+B is normally cursor-left in Pi (`docs/keybindings.md:57`) and a tmux prefix; preserve it at all times.

## Deferred
- F1: Standalone background Bash jobs belong to separate future work (user-deferred, scope option 1). A command already running inside a background worker stays part of that worker. An unrelated foreground tool in the main turn can still delay the main agent's reply.

## Assumptions

## Phase tracking

| Phase | Goal | Status |
|-------|------|--------|
| P1 | Chat during a background dispatch | In progress |
| P2 | Monitor and cancel individual agents | In progress |
| P3 | Move foreground work to the background without a restart | In progress |
| P4 | Redirect a running agent via RPC | In progress |

## Phases

### P1 — Chat during a background dispatch

**Goal:** Answer an unrelated prompt before a delegated job finishes, then receive its real outcome.

**Why this slice:** It demonstrates the user's main goal in the same Pi session, without changing how Pi itself schedules tool calls.

**Review:** logic

**Work (vertical):**
- Default dispatch to background in the main chat. Return a job ID promptly after validation and authorization, retain the child's progress independently of the returned tool call and deliver one outcome to the owning chat.
- Share the concurrency budget across background dispatches. Start three children by default and admit queued work as slots open. Preserve the separate eight-task batch limit. Update the documented default and cover overrides.
- Instruct the main agent to yield instead of polling and resume dependent work only once its prerequisites have actually succeeded. Test the default without a background flag.
- On entry to Ask mode with active workers, explain the read-only boundary accurately in the UI and model context. Preserve running work and enforce the launch restriction for all entry points including automatic continuation.
- Warn before leaving a session with live work when Pi offers a cancellable hook. A declined switch leaves the jobs intact. On shutdown, prevent further starts, cancel queued work, terminate owned children and their commands, and prevent stale callbacks reaching the next chat.
- Keep the existing inline result contract for non-interactive print callers (`extensions/subagent/index.ts:394` starts children with `-p --no-session`). Preserve one aggregate outcome per parallel dispatch and stop a failed chain at its failing step. Do not begin queued steps while Ask mode blocks new launches.
- Cover cancellation, shutdown and completion races with controlled child fixtures. Document the foreground/background distinction and observable limits.

**Done when:** Chat responds during a child's long command, interrupting the main chat leaves the worker intact, and the original result reaches the main agent once without a poll or restart.

#### QA — P1 (Manual)

| ID | Check | Mode | Status | Notes |
|----|-------|------|--------|-------|
| P1-Q1 | Start a worker without specifying background mode, with a long command and a unique completion marker. Ask the main agent a question; receive its answer before the marker, then see the marker once without prompting again. | Manual | Pending | |
| P1-Q2 | Interrupt an unrelated main response during a background command. Verify the same worker finishes without a restart. | Manual | Pending | |
| P1-Q3 | Decline a session switch and verify work continues. Then accept a switch, reload or quit with running and queued jobs. Verify no owned command survives, no queued task starts and no result appears in the replacement session. | Manual | Pending | |
| P1-Q4 | Switch to Ask mode during a running worker. Verify the warning, continued progress and read-only main chat. A new delegation is blocked until Work mode. | Manual | Pending | |
| P1-Q5 | With no override, launch two independent two-worker batches with overlapping long commands. Verify only three workers run at once and the fourth starts as a slot opens. Repeat with a lower configured limit. | Manual | Pending | |
| P1-Q6 | Check print-mode dispatch returns the actual result, a mixed parallel batch reports once with each outcome, and a failed chain does not start its next step. | Manual | Pending | |

### P2 — Monitor and cancel individual agents

**Goal:** See which agents are working and stop a specific one without aborting the rest.

**Why this slice:** A detached job needs an accessible status and stop control independent of the main turn.

**Review:** logic

**Work (vertical):**
- Render the compact above-editor list with per-worker ↑ input and ↓ output before elapsed time. Refresh totals on reported usage, not estimated streaming counts. Show live agent status, expose `/agents` for inspection and individual cancellation, and distinguish success, failure, timeout and cancellation in results.
- Support ↓ from the empty main editor, ↑/↓ selection, Enter into the live worker conversation, and Esc back to main. Label the active conversation and return key, preserve drafts and scroll positions, and never move focus on completion. Hide the idle widget; let `/agents` reopen completed results in this session. Keep the list legible at narrow widths.
- Test targeted cancellation with concurrent workers and document the controls.

**Done when:** The user can distinguish two workers with the same role, cancel one and receive the other's actual output. The widget follows Pi’s configured horizontal padding (R01), Pi’s native working glyph retains its animated colour (R02), and the idle monitor adds no extra line compared with stock Pi (R03). From an empty editor, ↓ selects directly in the existing widget, ↑/↓ moves the selection there, and Enter opens that worker without a duplicate picker. Esc returns to the main editor. `/agents` retains session history (R05). Inspection follows the same configured Pi inset throughout (R07). Elapsed runtime starts at admission, excludes queuing, and stops on completion (R10). Separate the header from Task and the inspection controls from Pi’s session line (R12).

#### QA — P2 (Manual)

| ID | Check | Mode | Status | Notes |
|----|-------|------|--------|-------|
| P2-Q1 | Start two workers with different tasks. Open `/agents`, cancel one and check that the other finishes normally and both statuses are accurate. | Manual | Pending | |
| P2-Q2 | Run multiple workers for several turns. Verify compact ↑ input and ↓ output before elapsed time on each row, matching that worker's reported usage without double counting. | Manual | Pending | |
| P2-Q3 | Navigate from the empty editor to a worker and back. Use `/agents` to revisit a finished worker. Verify draft and scroll state survive and completion does not steal focus or block main. | Manual | Pending | |

### P3 — Hand off foreground work

**Goal:** Move a running foreground subagent call into the background with Ctrl+Shift+B.

**Why this slice:** A user can change their mind about waiting without losing work.

**Review:** logic

**Work (vertical):**
- Provide an explicit foreground path and transfer the same run to background ownership on Ctrl+Shift+B. Resolve the foreground call without terminating its child or duplicating the final result.
- Keep the run ID and task label stable. Provide an explicit return path to the same worker and back to the main conversation, preserving the user's draft and clearly indicating the active target. Handle completion during a transition without losing the result.
- Provide a command fallback for terminals without a distinct Ctrl+Shift+B. Test handoff racing completion and normal editor shortcuts. Document when the key is available.

**Done when:** The main chat becomes available while the same child continues, and completion is reported once.

#### QA — P3 (Manual)

| ID | Check | Mode | Status | Notes |
|----|-------|------|--------|-------|
| P3-Q1 | Start a foreground worker with a long command, press Ctrl+Shift+B, ask a question and verify the original command completes once without a restart. Check plain Ctrl+B still activates tmux's prefix or Pi cursor-left outside tmux, even during a foreground run. | Manual | Pending | |

### P4 — Redirect a running agent

**Goal:** Tell the main agent to send a new instruction to a specific running worker via Pi RPC.

**Why this slice:** A correction can reach the worker without losing its context or aborting the current command.

**Review:** logic

**Work (vertical):**
- Support steering through the main agent and directly in the selected worker conversation. Use Pi's bidirectional RPC for steering. Distinguish queued input from an instruction already acted upon, and handle missing or finished targets clearly.
- Reject steering in Ask mode at every entry point. Test targeting and delivery at a tool boundary, regression-test profile and watchdog behavior, and document steering limits.

**Done when:** The addressed worker follows the new instruction after its current tool finishes, without a restart or any instruction leaking to a sibling. The in-view acknowledgement omits duplicate worker labels and IDs, makes the tool boundary clear and does not equate queuing with execution (R08).

#### QA — P4 (Manual)

| ID | Check | Mode | Status | Notes |
|----|-------|------|--------|-------|
| P4-Q1 | While two workers are running long commands, ask the main agent to change only one worker's final marker. Verify the same workers finish with the expected distinct markers. | Manual | Pending | |
| P4-Q2 | In Ask mode, try to steer a running worker. Verify no instruction reaches it. Switch back to Work mode and verify steering is available. | Manual | Pending | |
| P4-Q3 | Send an instruction directly in the selected conversation. Confirm the target is clear, the instruction reaches that worker after its current tool and Esc returns to the original draft. | Manual | Pending | |

## Revisions

| R | Date | Class | Target | Summary | Status |
|---|------|-------|--------|---------|--------|
| [R01](revisions/R01-widget-padding.md) | 2026-12-28 | amend | P2 | Match Pi’s configured horizontal padding | applied |
| [R02](revisions/R02-working-glyph.md) | 2026-12-28 | amend | P2 | Restore the native working glyph colour | applied |
| [R03](revisions/R03-idle-spacing.md) | 2026-12-28 | amend | P2 | Preserve native idle spacing | applied |
| [R04](revisions/R04-compact-widget.md) | 2026-12-28 | amend | P2 | Simplify the default sub-agent monitor (A) | applied |
| [R05](revisions/R05-inline-selection.md) | 2026-12-28 | gap | P2 | Navigate the existing widget directly | applied |
| [R06](revisions/R06-readable-conversation.md) | 2026-12-28 | amend | P2 | Conversation-first inspection (A) | applied |
| [R07](revisions/R07-inspection-padding.md) | 2026-12-28 | amend | P2 | Match inspection to Pi padding | applied |
| [R08](revisions/R08-steering-notice.md) | 2026-12-28 | amend | P4 | Remove duplicate worker wording | applied |
| [R09](revisions/R09-activity-indicators.md) | 2026-12-28 | amend | P2 | Replace slow loading indicators | applied |
| [R10](revisions/R10-execution-clock.md) | 2026-12-28 | amend | P2 | Exclude queue time from runtime | applied |
| [R11](revisions/R11-worker-model.md) | 2026-12-28 | amend | P2 | Show the lowercase model ID at right | applied |
| [R12](revisions/R12-inspection-spacing.md) | 2026-12-28 | gap | P2 | Separate the header, task and controls | applied |
| [R13](revisions/R13-excerpt-ellipsis.md) | 2026-12-28 | gap | P2 | Match the task ellipsis colour | applied |
| [R14](revisions/R14-foreground-notice.md) | 2026-12-28 | amend | P3 | Compact foreground notification with right-aligned action | applied |
| [R15](revisions/R15-header-bullet.md) | 2026-12-28 | amend | P2 | Separate the sub-agent count with a bullet | applied |
| [R16](revisions/R16-loading-symbol.md) | 2026-12-28 | amend | P2 | Use static filled and hollow status dots | applied |
| [R17](revisions/R17-inline-handoff.md) | 2026-12-28 | amend | P3 | Show handoff in the standard subagent tool row | applied |
