---
artifact: revision
r: 3
date: 2026-12-27
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P1]
commit: 0112e353e8543dafa122a8bd9c23e94363281c21
---

# R03 — Improve footer contrast

## Asked

> 3. The brightness is a little too low right now, almost unreadable

## Shared context

> 1. I'd not display the minutes until below 1 hour, to improve formatting
> 2. For the countdown, I'd have one bar, with a separator or a slot in between, like you originally proposed, entire bar represents the total window, separation represents autocompaction (if enabled), configured autocompaction if configured and otherwise the default against the model
> 3. The brightness is a little too low right now, almost unreadable

## Items

- **R03.1 — amend · P1.** Brighten the three monochrome rows using the theme, without changing other extension statuses.
  - Superseded: D10's dim styling.

## Interview

- **R03-Q1.** Keep native dim or use the recommended brighter muted style? Contrast depends on the theme.
  - Answer: “3. The brightness is a little too low right now, almost unreadable”
  - Confirmed direction: The current dim style is almost unreadable. Increase brightness with the proposed theme-relative muted style, keeping the footer monochrome.

## Recorded

- R03.1 applied — Brighter monochrome footer. R03 supersedes D10 on brightness only. Style all three footer rows with the brighter monochrome Pi `muted` theme token rather than `dim`. Preserve other extensions’ statuses.
- Superseded: the following original wording where it conflicts with this revision.

> - D10: Dim responsive row with lowercase, right-aligned `work` or `ask`, no mode icon; keep backend details in `/modes` and preserve other extension statuses. Drop reset countdowns before shortening then dropping bars; prioritize percentages and mode (user-approved over a fixed layout).
