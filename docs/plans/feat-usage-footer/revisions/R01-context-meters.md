---
artifact: revision
r: 1
date: 2026-12-27
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P1]
commit: 4510fa90552f45436e9701e1b04325b9fe5305d6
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

## Recorded

- R01.1 applied — Full-window context bar with a compaction divider. R01 supersedes D11 and D13 on the denominator. Show one `ctx` bar and percentage against the full model context window. A separator within the bar marks the effective auto-compaction threshold under D12. Omit the separator for disabled, invalid or non-interior thresholds and where too narrow to place it meaningfully. No raw counts or extra meter.
- Superseded: the following original wording where it conflicts with this revision.

> - D11: Base `ctx` on the active agent’s effective auto-compaction threshold where configured, with a default for agents without overrides. Do not hardcode 116k (user-directed over showing only nominal model capacity).
>
> - D13: Show just the `ctx` bar and percentage, never a raw used/limit token pair, even at full width. With auto-compaction enabled use the effective Pi threshold, including Pi’s default reserve when unconfigured; when disabled use the full active model context window. Leave Pi settings untouched (user-directed, percentage only over counts; user-approved threshold behavior).
>
> | P1-Q1 | Open Pi with a model override and compare the displayed percent with current tokens divided by the compaction threshold. Switch to an unconfigured model and check the active default is used. Never show the raw pair. | Manual | Pending | |
