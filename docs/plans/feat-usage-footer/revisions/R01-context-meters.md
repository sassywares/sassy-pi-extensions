---
artifact: revision
r: 1
date: 2026-12-27
generated_by: sassy-plan@0.19.9
status: open
confirmed: true
supersedes: []
depends_on: []
phases: [P1]
commit: null
---

# R01 — Separate model capacity from auto-compaction pressure

## Asked

> 1. In the context, we decided to display actual size and configured autocompaction separately, but I just see one bar that probably looks up to the autocompact as the percentage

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

- **R01.1 — amend · P1.** Distinguish usage of the full model window from progress toward the effective compaction threshold.
  - Superseded: D11 and D13 currently specify a single threshold-based ctx meter.

## Interview

- **R01-Q1.** Recommend `ctx` for full-window usage and `compact` for threshold usage, each with a bar and percentage. Hide the second meter when disabled, invalid or identical. Costs extra width; drop the countdown and shrink bars before removing bars. Confirm two meters versus a single bar with a threshold marker.
  - Answer: “2. For the countdown, I'd have one bar, with a separator or a slot in between, like you originally proposed, entire bar represents the total window, separation represents autocompaction (if enabled), configured autocompaction if configured and otherwise the default against the model”
  - Confirmed direction: One bar, not two. Its fill and percentage use the entire model window. A separator marks the effective enabled compaction threshold, including the default. No separate progress meter.
