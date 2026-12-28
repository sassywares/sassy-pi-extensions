---
artifact: revision
r: 3
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P2]
commit: c238122c8ccd7ba24b530766ecb7161938d5f7ee
---

# R03 — Preserve native idle spacing

## Asked

> 3. Then I don't know why, but I suppose that the space where we insert the widget, when the widget isn't there, there still is some unnecessary space over there. I don't know if that space is intentional, but there is almost a line of space that is just that just wasn't there before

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

- **R03.1 — amend · P2.** When there are no live workers, reserve no additional row compared with stock Pi.
  - Superseded: none — appends to P2’s Done when.

## Recorded

- R03.1 applied: idle monitor presence is tracked and cleared on transition or teardown; 6 UI tests passed.
- Supersession: none.
