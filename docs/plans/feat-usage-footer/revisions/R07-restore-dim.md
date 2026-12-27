---
artifact: revision
r: 7
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: [R03.1]
depends_on: []
phases: [P1]
commit: 4fcce7245b32291a644d06b67d6993fa391f0eea
---

# R07 — Restore dim footer styling

## Asked

> 4. Let's revert the color of the footer, too bright now

## Shared context

> 1. Countdown is perfect
> 2. For the ctx, let's have just a very brief space between the 2 bars
> 3. I can't make the shortcut work, it used to work, idk why it doesn't anymore, it inserts a µ instead now, I'm on a mac
> 4. Let's revert the color of the footer, too bright now

## Items

- **R07.1 — amend · P1.** Restore Pi’s original dim style across all three main rows without changing statuses or layout.

## Interview

- **R07-Q1.** Restore the prior dim styling rather than the brighter muted treatment?
  - Confirmed: “Let's revert the color of the footer, too bright now” — restore `dim` on the three main rows.

## Recorded

- R07.1 applied — D21 restores the dim style to all three rows. The countdown and status lines are unchanged.
- Superseded on brightness:

> - D18: R03 supersedes D10 on brightness only. Style all three footer rows with the brighter monochrome Pi `muted` theme token rather than `dim`. Preserve other extensions’ statuses.
