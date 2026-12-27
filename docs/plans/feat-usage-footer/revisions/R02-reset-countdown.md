---
artifact: revision
r: 2
date: 2026-12-27
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: 336aa98c70b170c7e167ee7f5d6565dca1338451
---

# R02 — Format reset countdowns by remaining duration

## Asked

> 2. The time we display next to the usage limit, what time does it represent, is it the estimated time before we hit the limit, or the reset time? Also, this time should be in hours for limits less than a day, and days for limits more than a day, meaning:
> - Daily limit = hours
> - Weekly limit, remaining in more than a day = days with hours
> - Weekly limit, remaining less than a day = hours

## Shared context

> I approve everything, there are a couple of things we need to work on:
>
> 1. In the context, we decided to display actual size and configured autocompaction separately, but I just see one bar that probably looks up to the autocompact as the percentage
>
> 2. The time we display next to the usage limit, what time does it represent, is it the estimated time before we hit the limit, or the reset time? Also, this time should be in hours for limits less than a day, and days for limits more than a day, meaning:
> - Daily limit = hours
> - Weekly limit, remaining in more than a day = days with hours
> - Weekly limit, remaining less than a day = hours
>
> But before you have to tell me what that time represents, also, if I am not wrong, the color of the footer is now dimmer than what the default pi footer is?

## Items

- **R02.1 — amend · P2.** Format provider reset countdowns in days and hours for longer remaining periods, hours for a day or less.
  - Superseded: none — refines the countdown presentation.

## Interview

- **R02-Q1.** The timestamp represents a provider reset, not predicted exhaustion. Recommend days and hours above 24h and hours and minutes at or below 24h (minutes alone below 1h). Longer values lose minute precision. Confirm that minutes should remain on shorter countdowns.
  - Answer: “1. I'd not display the minutes until below 1 hour, to improve formatting”
  - Confirmed direction: Show minutes only below one hour; otherwise show hours up to a day, then days with hours. No change to the provider reset semantics.

## Recorded

- R02.1 applied — Compact reset countdown units. R02 refines D7. The local countdown is time remaining until the reported reset, not predicted exhaustion. Show minutes only below an hour, hours alone from one hour through 24 hours, and days with hours above 24 hours. Never display zero minutes for an unexpired window.
- Superseded: none; adds presentation rules to D7.
