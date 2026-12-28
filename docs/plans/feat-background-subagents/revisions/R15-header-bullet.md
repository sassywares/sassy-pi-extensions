---
artifact: revision
r: 15
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: 7f383f558f9801f44e3246d200cf9746d7205e66
---

# R15 — Separate the sub-agent count with a bullet

## Asked

> The agents widget header should get a bullet between sub-agents and number of running
>
> ```
> Sub-agents • 1 running
> ```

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

- **R15.1 — amend · P2.** Use the exact separator and spacing in `Sub-agents • 1 running` for the live widget count, preserving the controls and queue count.
  - Superseded: none — refines D12.

## Recorded

- D18 (R15): Use a bullet with one space on each side between the widget heading and the running count: `Sub-agents • 1 running`.
- Verification: 12 UI tests passed.
- Supersession: none.
