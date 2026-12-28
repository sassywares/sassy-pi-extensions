---
artifact: revision
r: 14
date: 2026-12-28
generated_by: sassy-plan@0.19.9
status: applied
confirmed: true
supersedes: []
depends_on: []
phases: [P3]
commit: b7a00eea1c500253b36eaa3853d89f04d190e7f3
---

# R14 — Compact foreground notification

## Asked

> The only thing I would change then is just that I would want us to make the block that notification block about a foreground sub agent to just display the metadata followed by the button needed to send the agent to the background. Also, the shortcut isn't CtrlShift B, it's Ctrl Capital V, and in order to type capital B, you have to press shift. So that's an implied thing. That's how we have other shortcuts working as well. You don't need to say CtrlShift B
>
> Let's first finalize what the notification block would look like and then we can just wrap this up

## Items

- **R14.1 — amend · P3.** Replace the full task prompt and explanatory text in the foreground notification with concise metadata followed by the handoff action. Use approved layout A with the shortcut/action group flush right, wrapping to a right-aligned second line only if necessary.
  - Superseded: none proposed for the actual binding. D10 protects plain Ctrl+b.

## Interview

- **R14-Q1 — Notification layout and key label.** Recommend a single line with foreground status, role, lowercase model if known, and a keycap plus action. Alternate: two lines. The request mentions both capital V and capital B; the current binding is `Key.ctrlShift("b")`. Recommend displaying `Ctrl+B` (capital B), with no keybinding change.
  - Answer: “A, with the ctrl+B part aligned to the right” — confirmed. Left: `Foreground sub-agent · reviewer · gpt-6.3-astra` with real role and lowercase model when known; right: `[Ctrl+B] Send to background`. Use Pi padding, theme and a highlighted keycap. No IDs, prompt, slash commands or explanatory copy. Only the label changes, not the binding.

## Recorded

- D17 records the approved foreground notice, implemented in the native tool renderer; the physical binding is unchanged.
- 24 dispatch tests passed.
- No supersession.
