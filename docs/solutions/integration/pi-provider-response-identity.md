---
title: Treat passive provider usage as ambiguous without request identity
category: integration
tags: [pi, usage, account-isolation]
created: 2026-12-28
---

## Context

Pi 1.11.0's HTTP `after_provider_response` event does not identify the originating request or account, and WebSocket transport can bypass that event. Associating every response with whichever account is active when it arrives can expose stale usage after an account or model switch; relying on the event alone also leaves a transport gap.

## Guidance

Only accept passive metadata when its request can be associated unambiguously with the current model and account generation. Omit ambiguous responses rather than guessing. Discard completions from an earlier account generation, including asynchronous refreshes that finish after a switch. The usage extension tracks request overlap and generations in `extensions/usage/index.ts` and invalidates account-bound work in `extensions/usage/acquisition.ts`.

For Codex, the transport gap can be covered by the native, account-bound usage request, subject to cooldown and the existing endpoint and credential checks. Do not substitute an arbitrary provider endpoint or infer allowance from token counts. Refresh on activity or switches, not idle polling.

## Applicability

Apply this when consuming Pi 1.11.0 provider metadata for account-specific display. Recheck event identity and transport guarantees when upgrading Pi; this is not a claim that every provider or future Pi version behaves identically.
