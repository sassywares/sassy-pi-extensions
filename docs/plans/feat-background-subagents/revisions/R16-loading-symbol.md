---
artifact: revision
r: 16
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: [R09.1]
depends_on: []
phases: [P2]
commit: 06ca31e81fedb7a15b5b117c7698976d75d139f0
---

# R16 — Choose a clearer activity indicator

## Asked

> For the loading indicator let's use something basic or something more prominent

## Shared context

> I would then also change some other things, especially the loading symbol. I don't like it, and so then I would like to change it, and then some other visual changes I will list down here:
>
> The agents widget header should get a bullet between sub-agents and number of running
>
> ```
> Sub-agents • 1 running
> ```
>
> For the loading indicator let's use something basic or something more prominent

## Items

- **R16.1 — amend · P2.** Replace the rotating arc with a static accent `●` for running and a dim `○` for queued or held workers, both in the widget and in inspection. Do not pulse. Leave queued rows static and Pi’s own indicator unchanged.
  - Superseded: “D14 (R09): Animate active sub-agent indicators with a rotating arc at about 100 ms per frame while visible. Queued indicators remain static.”

## Interview

- **R16-Q1 — Running indicator.** A: solid accent dot with a gentle brightness pulse. B: rotating filled quarters. C: ASCII spinner. Recommend A for legibility and contrast with the queued hollow circle.
  - Answer: “I'd go with A” — confirmed the gently pulsing solid accent dot `●` in both the live widget and inspection. Keep queued `○` static.
- **R16-Q2 — Reopened before implementation.** “We could maybe even go with just a filled dot for a running agent and an empty, like right now, for a queued or paused one, what do you think?” Recommended a static accent dot for running, dim hollow dot for queued or held, and no animation.
  - Answer: “yes” — confirmed static dots instead of pulsing. Supersedes “D19 (R16): Option A supersedes D14’s rotating arc: show a solid `●` with a gentle theme-accent brightness pulse for running workers in the widget and inspection. Keep queued `○` still, animate only while visible, and leave Pi’s own indicator unchanged.” before any implementation of that option.

## Recorded

- Superseded: “D14 (R09): Animate active sub-agent indicators with a rotating arc at about 100 ms per frame while visible. Queued indicators remain static.”
- Superseded: “D19 (R16): Option A supersedes D14’s rotating arc: show a solid `●` with a gentle theme-accent brightness pulse for running workers in the widget and inspection. Keep queued `○` still, animate only while visible, and leave Pi’s own indicator unchanged.”
- D20 is the final choice. 12 UI tests passed. Pi’s own indicator unchanged.
