---
artifact: revision
r: 13
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: c240d765b60f81834305fcc9b9c6415affd66832
---

# R13 — Keep the task ellipsis dim

## Asked

> I like this, please note that the ellipsis of the task description against a subagent for some reason isn't the same color as the description itself, any specific reason why?

## Shared context

> I like this, please note that the ellipsis of the task description against a subagent for some reason isn't the same color as the description itself, any specific reason why?
>
> then, the model names should be displayed in all lows, such as gpt-6.3-astra

## Items

- **R13.1 — gap · P2.** D12 calls for a dim task excerpt. Pi’s truncation adds an SGR reset before the trailing dots, making them brighter. Keep the complete excerpt, including the ellipsis, in the same dim colour without affecting other fields.
  - Superseded: none — restores D12.

## Recorded

D16 suppresses the truncation reset so the ellipsis remains dim. ANSI and width tests cover the behavior; 12 UI tests passed. No supersession.
