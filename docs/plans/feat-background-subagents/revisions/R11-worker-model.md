---
artifact: revision
r: 11
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: 239bad405de216a885cd3e0f52176be61dcdbd6d
---

# R11 — Show the effective model at right

## Asked

> - we could probably also display the model each subagent is using, on the right side, what do you think?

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

- **R11.1 — amend · P2.** Display the lowercase effective model ID without provider prefix (for example `gpt-6.3-astra`) in a muted column on the right before usage/time on wide widget and inspection rows. Omit the column first when narrow; do not guess a model that has not been resolved.
  - Superseded: none — adds to P2’s Done when.

## Interview

- **R11-Q1.** Recommend a short, muted effective model before token and time columns on wide widget and inspection rows, omitted first on narrow terminals so task and metrics stay legible. Alternative: inspection only.
  - Answer: “I like this” — approved both views with this refinement:

> then, the model names should be displayed in all lows, such as gpt-6.3-astra

## Follow-up context

> I like this, please note that the ellipsis of the task description against a subagent for some reason isn't the same color as the description itself, any specific reason why?
>
> then, the model names should be displayed in all lows, such as gpt-6.3-astra

## Recorded

- D15 adds the muted lowercase effective model ID to widget and inspection rows, omitting it first when narrow; no prior text was superseded.
- The fixture readiness guard synchronizes steering; 34 focused tests passed.
