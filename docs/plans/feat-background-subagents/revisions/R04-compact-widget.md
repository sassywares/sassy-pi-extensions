---
artifact: revision
r: 4
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: b14b80326489c671740eb3a020ef35c6fefe1390
---

# R04 — Simplify the default sub-agent monitor

## Asked

> 4. There is the visual of the widgets themselves. They don't look like the claude code sub-agents. They instead look very cluttery and messed up. I will give you some details:
>
> - First of all the line that says agents and then this many running and then these are the actions. It should say sub-agents
>
> - Afterwards, each line or each agent says too many things. So each line essentially says running worker, worker ID, job ID, and then the prompt and then the tool, then the input and output tokens, and then the elapsed time
>
> - We should be displaying here in the default view should just be The status followed by the name followed by a truncated prompt, meaning the prompt shouldn't not the entire prompt, just part of it, or maybe not the prompt at all. I'm not sure about the prompt. And then we also don't need to display the tool. And then on the right side, aligned to the right, we should display the time and the tokens
>
> Ideally I would want you to sketch me something and then based on the sketch we can come to an agreement on what the visual should look like
>
> I would also make this be either dimmed out or be somewhat different have some colours maybe right now it's almost like a chunk of text that means nothing

## Shared context

> I like the idea, I don't like the visuals, there are some issues, I will point each of them out:
>
> 1. The very first one is the padding of the widget. If you look at the actual content of pie of the chat window, there is some very slight padding, and it's also configurable in Pi but the widget doesn't really respect that padding
>
> 2. Next up is that the working glyph or the symbol that we show when pi is working. It used to be of the same color as the animating glyph behind it, but now it's grey, so we can make it be the same color again. That would be great
>
> 3. Then I don't know why, but I suppose that the space where we insert the widget, when the widget isn't there, there still is some unnecessary space over there. I don't know if that space is intentional, but there is almost a line of space that is just that just wasn't there before
>
> 4. There is the visual of the widgets themselves. They don't look like the claude code sub-agents. They instead look very cluttery and messed up. I will give you some details:
>
> - First of all the line that says agents and then this many running and then these are the actions. It should say sub-agents
>
> - Afterwards, each line or each agent says too many things. So each line essentially says running worker, worker ID, job ID, and then the prompt and then the tool, then the input and output tokens, and then the elapsed time
>
> - We should be displaying here in the default view should just be The status followed by the name followed by a truncated prompt, meaning the prompt shouldn't not the entire prompt, just part of it, or maybe not the prompt at all. I'm not sure about the prompt. And then we also don't need to display the tool. And then on the right side, aligned to the right, we should display the time and the tokens
>
> Ideally I would want you to sketch me something and then based on the sketch we can come to an agreement on what the visual should look like
>
> I would also make this be either dimmed out or be somewhat different have some colours maybe right now it's almost like a chunk of text that means nothing

## Items

- **R04.1 — amend · P2.** Show Sub-agents, status glyph, role and aligned usage and duration. Move IDs and tool details out of the default view. Use the approved dim, truncated prompt excerpt, dropping it first when width is limited.
  - Superseded: “D9: Use sketch A, a compact live list directly above the editor. Each row shows status, role, current activity, cumulative ↑ input and ↓ output tokens, then elapsed time. Use the existing usage counters and compact number formatting (`extensions/subagent/index.ts:119–142,542–543`). Include the running count and `↓ inspect · /agents` hint (user-directed over B and C).”

## Interview

- **R04-Q1 — Default row.** A: a short, dim task excerpt next to each role. B: role only with stable ordinal for duplicates. Recommend A: same-role workers are easier to identify; on narrow screens hide the excerpt first. Keep IDs and tools in inspection only. Use theme accents for running glyphs, muted text for secondary information and an explicit queued symbol.
  - Answer: “A” — confirmed the compact row with a dim, truncated prompt, theme accent spinner, right-aligned ↑ input, ↓ output and elapsed time. The selected-row behavior is tracked separately in R05.

## Recorded

Superseded decision:

> D9: Use sketch A, a compact live list directly above the editor. Each row shows status, role, current activity, cumulative ↑ input and ↓ output tokens, then elapsed time. Use the existing usage counters and compact number formatting (`extensions/subagent/index.ts:119–142,542–543`). Include the running count and `↓ inspect · /agents` hint (user-directed over B and C).

D12 records the approved replacement. Verification: 7 UI tests passed.
