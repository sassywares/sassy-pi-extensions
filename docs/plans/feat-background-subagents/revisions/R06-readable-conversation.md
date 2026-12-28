---
artifact: revision
r: 6
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: 54cb03746174cf2ce5b5bcfe81c628352d0362b4
---

# R06 — Give the selected worker a readable conversation

## Asked

> Then the inspection output or when you enter an agent what you see there I cannot read it I see three lines of agents and then worker worker ID the job ID what it's doing and then its output just everything crum crumbled and combined into this giant sloppy mess Should be some separation should be some dividers proper formatting all those things

## Shared context

> A
>
> Afterwards, I don't really find the inspection useful. So let's say you have three agents running. You inspect, and then you have the same three agents again, and you have to select from one of them instead of just selecting one of them, you have to now see all three of them again. There's a separate list now, and if we can't make it, then we can select one of them from the list itself. We could just remove this feature. But if we can make it that the list itself becomes inspectable and we just select one of them, that would be the better option.
>
> Then the inspection output or when you enter an agent what you see there I cannot read it I see three lines of agents and then worker worker ID the job ID what it's doing and then its output just everything crum crumbled and combined into this giant sloppy mess Should be some separation should be some dividers proper formatting all those things

## Items

- **R06.1 — amend · P2.** Present only the selected worker, separating its task, tool activity, readable results and formatted assistant messages. Keep IDs out of the default header. Preserve navigation, identity, scroll, steering and draft behavior.
  - Superseded: none — extends P2’s conversation layout.

## Interview

- **R06-Q1 — Tool output density.** Recommend a conversation with a small fixed header and footer, a scrolling task and messages, compact successful tool summaries with expandable details and visible errors. Alternatively expand tool output inline by default, trading space for immediate detail.
  - Answer: “A” — confirmed conversation-first. Hide the main widget while viewing a worker, use subtle dividers, a fixed role/status/usage header and contextual footer, separated task, Markdown messages and compact tool rows. Allow expanding individual results, show failures immediately, and keep IDs out of normal view.

## Recorded

D13 was applied: the conversation separates the task and Markdown messages, with expandable tools and fixed controls. No supersession. 64 tests passed. Narrow terminals may clip controls or the failure cue; live TUI QA is pending.
