---
artifact: revision
r: 8
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P1]
commit: 12ba5b745ebc4f740e02b297a00361159c6e1267
---

# R08 — Abbreviate the home directory in the footer

## Asked

> There is but one thing, if you could abbreviate the root directory to just be ~ in the first row, that's how the default was and it also saves some space for longer paths, that'd be great

## Items

- **R08.1 — amend · P1.** Match Pi’s native home-directory abbreviation in the first row before fitting it to the terminal. Preserve the branch and session name.
  - Superseded: none — clarifies the location in D6.

## Interview

- **R08-Q1.** Confirm the native Pi rule for the already approved first row: display the home directory as `~`, descendants as `~/…`, and leave unrelated paths (including filesystem root) unchanged. This saves columns without changing the actual working directory.
  - Answer: “apply” — confirmed the native Pi rule.

## Recorded

- R08.1 applied — D22 adds home shorthand to row one before width fitting. Branch, session name and unrelated paths are preserved.
- Superseded: none; this clarifies D6.
