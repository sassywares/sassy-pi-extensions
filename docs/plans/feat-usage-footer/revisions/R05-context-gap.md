---
artifact: revision
r: 5
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: [R01.1]
depends_on: []
phases: [P1]
commit: 323f64932b54f2146323a98e8ef1c6b3546e0209
---

# R05 — Separate the context segments with a space

## Asked

> 2. Since the 2 sections of the context bar are separated anyways, we don't really need a pipe between them, just the space is enough

## Shared context

> 1. I still see the hours, such as 6d1h, same rule as the minutes is what I'd want, just 6d, and then just 5h, and then just 42m, you get the idea?
> 2. Since the 2 sections of the context bar are separated anyways, we don't really need a pipe between them, just the space is enough
> 3. Can you check if the mode shortcut is working? It's alt+M, right?

## Items

- **R05.1 — amend · P1.** Use one plain space instead of the pipe in the existing threshold slot without changing bar geometry or compaction logic.
  - Refines D16 without changing the threshold calculation or position.

## Interview

- **R05-Q1.** Keep a visible marker or a whitespace slot? A gap is subtler without costing more width.
  - Answer confirmed by the explicit request above: Use a single space in place of the visible divider, keeping the same width and position.

## Recorded

- R05.1 applied — D20. Use one plain space instead of the pipe in the existing threshold slot without changing bar geometry or compaction logic.
- Specifies the separator glyph as a space; the prior decision otherwise stands:

> - D16: R01 supersedes D11 and D13 on the denominator. Show one `ctx` bar and percentage against the full model context window. A separator within the bar marks the effective auto-compaction threshold under D12. Omit the separator for disabled, invalid or non-interior thresholds and where too narrow to place it meaningfully. No raw counts or extra meter.
