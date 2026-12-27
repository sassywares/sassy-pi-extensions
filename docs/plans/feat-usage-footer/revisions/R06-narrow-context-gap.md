---
artifact: revision
r: 6
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: dropped
confirmed: false
supersedes: [R05.1]
depends_on: []
phases: [P1]
commit: null
---

# R06 — Minimize the context gap

## Asked

> 2. For the ctx, let's have just a very brief space between the 2 bars

## Shared context

> 1. Countdown is perfect
> 2. For the ctx, let's have just a very brief space between the 2 bars
> 3. I can't make the shortcut work, it used to work, idk why it doesn't anymore, it inserts a µ instead now, I'm on a mac
> 4. Let's revert the color of the footer, too bright now

## Items

- **R06.1 — amend · P1.** Keep the smallest visible separation between the context segments without changing the usage calculation.

## Interview

- **R06-Q1.** Pi measures normal, thin and hair spaces as one column, and a zero-width space cannot separate the segments. Retain the smallest visible gap, or change the separator design?
  - Answer: retain the existing one-column gap. The user approved the final layout on 2026-12-28.

## Recorded

No additional change was needed. R05 already uses the smallest visible gap Pi can display, and the user approved keeping it.
