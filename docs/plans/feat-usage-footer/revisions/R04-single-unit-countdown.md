---
artifact: revision
r: 4
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: [R02.1]
depends_on: []
phases: [P2]
commit: 5641e7854474022ec92b3f33e4f589827af43937
---

# R04 — Show one reset unit

## Asked

> 1. I still see the hours, such as 6d1h, same rule as the minutes is what I'd want, just 6d, and then just 5h, and then just 42m, you get the idea?

## Shared context

> 1. I still see the hours, such as 6d1h, same rule as the minutes is what I'd want, just 6d, and then just 5h, and then just 42m, you get the idea?
> 2. Since the 2 sections of the context bar are separated anyways, we don't really need a pipe between them, just the space is enough
> 3. Can you check if the mode shortcut is working? It's alt+M, right?

## Items

- **R04.1 — amend · P2.** Show only the largest applicable unit: whole days from 24h, whole hours from 1h, otherwise minutes. Retain expiry and nonzero minute handling.
  - Supersedes the multi-unit presentation in D17.

## Interview

- **R04-Q1.** Should a day count still include hours? One unit saves space at the cost of that detail.
  - Answer confirmed by the explicit request above: Use one unit rather than preserving hour detail above a day. Examples explicitly specified: `6d`, `5h`, `42m`.

## Recorded

- R04.1 applied — D19. Show only the largest applicable unit: whole days from 24h, whole hours from 1h, otherwise minutes. Retain expiry and nonzero minute handling.
- Supersedes the units in this earlier wording:

> - D17: R02 refines D7. The local countdown is time remaining until the reported reset, not predicted exhaustion. Show minutes only below an hour, hours alone from one hour through 24 hours, and days with hours above 24 hours. Never display zero minutes for an unexpired window.
