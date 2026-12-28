---
artifact: revision
r: 8
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P4]
commit: ce8d80efbc3a504ccdf623e0b74beecb83fbd305
---

# R08 — Remove duplicate worker wording

## Asked

> - Notice this inspection:
> ```
> worker · running · 2m 42s · ↑92 ↓28
> Worker worker: steering queued; it has not necessarily been acted upon.
> Task
> Run `python3 probe.py epsilon 90` in the current working directory and report its result. Do nothing else.
> ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
> ❯ ▸ bash · python3 probe.py epsilon 90 · running
> ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
> Esc main · ↑↓ scroll · Tab tool · Enter expand · s steer · x cancel · i IDs
> ```
>
> What does "Worker worker" mean, why worker twice?
>
> - When does the steering actually apply?

## Shared context

> - Padding is missing from the subagent details/inspection
>
> - Notice this inspection:
> ```
> worker · running · 2m 42s · ↑92 ↓28
> Worker worker: steering queued; it has not necessarily been acted upon.
> Task
> Run `python3 probe.py epsilon 90` in the current working directory and report its result. Do nothing else.
> ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
> ❯ ▸ bash · python3 probe.py epsilon 90 · running
> ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
> Esc main · ↑↓ scroll · Tab tool · Enter expand · s steer · x cancel · i IDs
> ```
>
> What does "Worker worker" mean, why worker twice?
>
> - When does the steering actually apply?
>
> - The loading indicators are too slow compared to Pi's own indicator, switch them to something else
>
> - Even if a session is queued, it's elapsed time continues to go like running sessions
>
> - we could probably also display the model each subagent is using, on the right side, what do you think?
>
> - The inspection UI is still too messy:
> -- There is no space between the header and "Task"
> -- The bottom options or footer displays directly above the path/session name line, it doesn't even look like is related to the subagent

## Items

- **R08.1 — amend · P4.** Use an ID-free, non-repeating steering notice in the selected worker. Describe the queue boundary accurately without implying execution or delivery. Preserve input-hook and failure distinctions.
  - Superseded: none — adds to P4’s Done when.

## Recorded

The ID-free steering notice clears on the next user event or finish; it does not provide per-request correlation. 32 tests passed. No supersession.
