---
title: Render foreground actions at the tool row's current width
category: integration
tags: [pi-tui, rendering, subagents]
created: 2026-12-28
---

## Context
A foreground subagent needs a right-aligned handoff action without duplicating its normal tool display. A notification is a preformatted string, so it cannot recalculate alignment when the terminal width changes.

## Guidance
Use the active tool row's width-aware `render(width)` rather than a separate foreground notification. `extensions/subagent/index.ts` measures the title and action with `visibleWidth`, aligns them when they fit, and otherwise moves the action to a right-aligned second line. It invalidates the call when foreground state changes, so the action disappears on handoff or completion while the ordinary preview remains.

## Applicability
Use this pattern for live, width-dependent tool-call affordances in Pi's TUI; a static notification remains suitable for a transient message that does not need reflow. The plan records 71 passing tests, but live manual QA was not certified.
