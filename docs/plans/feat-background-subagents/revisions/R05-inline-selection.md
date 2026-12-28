---
artifact: revision
r: 5
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: 844405ec363625ab2f81f1f7d9104d801a0f7142
---

# R05 — Select a worker directly in the existing live widget

## Asked

> Afterwards, I don't really find the inspection useful. So let's say you have three agents running. You inspect, and then you have the same three agents again, and you have to select from one of them instead of just selecting one of them, you have to now see all three of them again. There's a separate list now, and if we can't make it, then we can select one of them from the list itself. We could just remove this feature. But if we can make it that the list itself becomes inspectable and we just select one of them, that would be the better option.

## Shared context

> A
>
> Afterwards, I don't really find the inspection useful. So let's say you have three agents running. You inspect, and then you have the same three agents again, and you have to select from one of them instead of just selecting one of them, you have to now see all three of them again. There's a separate list now, and if we can't make it, then we can select one of them from the list itself. We could just remove this feature. But if we can make it that the list itself becomes inspectable and we just select one of them, that would be the better option.
>
> Then the inspection output or when you enter an agent what you see there I cannot read it I see three lines of agents and then worker worker ID the job ID what it's doing and then its output just everything crum crumbled and combined into this giant sloppy mess Should be some separation should be some dividers proper formatting all those things

## Items

- **R05.1 — gap · P2.** D11 says “From an empty editor ↓ selects the live list, ↑/↓ navigates, Enter opens the selected conversation, and Esc returns to main.” Currently ↓ opens a second live-only picker via show(ctx, true). Select and navigate the actual widget rows, opening only the chosen conversation on Enter. Keep /agents for session history and explicit cancellation. Removal of inspection is a fallback only if direct selection proves impossible.

## Recorded

- **R05.1 — fixed.** Closed the D11 gap by selecting live workers directly in the existing widget; no plan text was superseded.
- Keyboard handling preserves normal editor input, stale cancellation cannot target another worker, and the confirmation prompt fits narrow widths. Eight focused UI tests passed.
