---
artifact: revision
r: 9
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: 001a6a896e7bb30d1ee22dd7ca9ddb411e7f153f
---

# R09 — Replace slow loading indicators

## Asked

> - The loading indicators are too slow compared to Pi's own indicator, switch them to something else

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

- **R09.1 — amend · P2.** Replace the slow animated glyphs with a more responsive, theme-aware activity indicator on live workers. Keep queued rows static.
  - Superseded: none — adds to P2’s Done when.

## Interview

- **R09-Q1.** Recommend a compact rotating arc at approximately 100 ms, animated only while visible; keep history and layout updates independent of animation. Confirm as part of the visual sketch.
  - Answer: “I like this” — approved the revised layout with active rotating arcs and static queued indicators.

## Recorded

- Applied D14: visible running workers use rotating arcs at approximately 100 ms per frame; queued indicators remain static.
- Validation: 11 UI tests passed.
- Supersession: none.
