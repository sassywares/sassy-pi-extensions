---
artifact: revision
r: 10
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: 37ff62a475de557f3042b5a53a2b8689aad8baf8
---

# R10 — Exclude queue time from runtime

## Asked

> - Even if a session is queued, it's elapsed time continues to go like running sessions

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

- **R10.1 — amend · P2.** Do not show advancing run time for queued workers. Start the runtime clock at admission, freeze on completion, and never count waiting time, including in history.
  - Superseded: none — adds to P2’s Done when.

## Recorded

- P2’s Done when adds: “Elapsed runtime starts at admission, excludes queuing, and stops on completion (R10).” No prior text was superseded.
- The display clock excludes queue and Ask waiting; 36 focused tests passed.
