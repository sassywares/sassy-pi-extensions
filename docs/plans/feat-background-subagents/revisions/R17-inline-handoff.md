---
artifact: revision
r: 17
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: [R14.1]
depends_on: []
phases: [P3]
commit: 6e5316c173e1c154b73680422da7162e6e1d38b3
---

# R17 — Show the handoff action in the standard subagent row

## Asked

> Now that I think about it, instead of inventing a new UI for the foreground sub-agent notification, the default sub-agent notification that we already have that says sub-agent worker and then just says that the prompt, the output, all these things. If we just inject a control B center background on the right side of this, I think we're already in a good position. We don't really need a separate UI. Right now, it's kind of distracting to see three or four different types of UIs, and I think we can minimize this

## Items

- **R17.1 — amend · P3.** Keep the normal tool title, task preview and output. Add just the right-aligned `[Ctrl+B] Send to background` action to the title while the run is eligible. Keep the actual binding and normal background, completed and replayed displays unchanged.
  - Superseded: “D17 (R14): Use foreground notice A: left-aligned `Foreground sub-agent · role · lowercase-model` (model when known) and a highlighted `[Ctrl+B] Send to background` action aligned to the right edge of Pi’s padded content area. Fall back to a right-aligned second line on narrow terminals. No prompt, IDs or extra commands. Capital B implies Shift in the label; D10’s physical binding is unchanged.”

## Interview

- **R17-Q1 — Standard tool display.** Recommend preserving the normal title and result rendering, including ordinary prompt previews and expanded output. Add only the right-aligned action on the title line, wrapping it beneath the title if necessary. No extra notice, model line or foreground-specific body.
  - Answer: “finalize” — approved the standard subagent tool block with only the right-aligned action added while foregrounded. Remove it on handoff or completion.

## Recorded

- Superseded: “D17 (R14): Use foreground notice A: left-aligned `Foreground sub-agent · role · lowercase-model` (model when known) and a highlighted `[Ctrl+B] Send to background` action aligned to the right edge of Pi’s padded content area. Fall back to a right-aligned second line on narrow terminals. No prompt, IDs or extra commands. Capital B implies Shift in the label; D10’s physical binding is unchanged.”
- D21 uses the native subagent tool row for the foreground handoff action.
- Partial results do not falsely display success.
- 71 tests passed.
