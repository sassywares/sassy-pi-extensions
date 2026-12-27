---
type: feat
status: active
created: 2026-12-27
updated: 2026-12-28
---

# Provider-aware usage footer

## Intent
Show context pressure and the active provider’s session allowance at a glance in Pi, with reusable usage data independent of the footer.

## Decisions
- D1: Session means the short-term provider allowance (e.g. 5h), not cumulative conversation tokens already reported in Pi's stats (user-directed, option A).
- D2: Use the compact row with lowercase `ctx`, no duplicate provider label, no added colors and no mode chevron (user-directed, over a detailed or multi-provider display to save space).
- D3: Keep usage separate from rendering so other extensions can consume it (user-approved, over embedding it in the mode badge).
- D4: Adapt to the current provider and actual reported limits rather than hardcoding plan tiers. Where relevant, support provider balances such as DeepSeek's (user-directed; context and short-term usage take priority).
- D5: When short-term and weekly limits coexist, show only the short-term window, even when weekly consumption is high (user-directed, option 1 over both or threshold-based display).
- D6: Retune all three rows rather than preserving the native stats line verbatim. Keep location and session name on row one; session statistics and provider/model/thinking on row two; context, provider usage and mode on row three. Show context only once, on row three (user-directed, option 1 to remove duplication).
- D7: Prefer usage metadata from existing responses. When needed, refresh via supported provider-specific requests in the background on model switches and after activity, with caching and a cooldown. No idle polling; calculate reset countdowns locally (user-approved, hybrid over passive-only or scheduled polling).
- D8: Initial adapters: OpenAI Codex (short-term window, weekly if weekly-only), DeepSeek (remaining balance), Anthropic (subscription window where accessible). Other providers retain context only alongside the standard session stats and mode (user-approved, no further adapters for initial release).
- D9: Silently omit unavailable usage rather than adding warnings or spinners. Keep still-valid cached values during refreshes; drop expired values and never carry them across accounts. Leave context and mode visible (user-approved over explicit failure indicators).
- D10: Dim responsive row with lowercase, right-aligned `work` or `ask`, no mode icon; keep backend details in `/modes` and preserve other extension statuses. Drop reset countdowns before shortening then dropping bars; prioritize percentages and mode (user-approved over a fixed layout).
- D11: Base `ctx` on the active agent’s effective auto-compaction threshold where configured, with a default for agents without overrides. Do not hardcode 116k (user-directed over showing only nominal model capacity).
- D12: Pi resolves the reserve by exact provider/model override, then ordinary setting, then 16,384 by default in Pi 1.11.0. Auto-compaction triggers above contextWindow minus reserveTokens; keepRecentTokens is not subtracted. Use effective merged settings (from Pi 1.11.0: `docs/compaction.md:29–37,434–461`, `docs/extensions.md:2165–2167`, `dist/core/compaction/compaction.js:173–176`).
- D13: Show just the `ctx` bar and percentage, never a raw used/limit token pair, even at full width. With auto-compaction enabled use the effective Pi threshold, including Pi’s default reserve when unconfigured; when disabled use the full active model context window. Leave Pi settings untouched (user-directed, percentage only over counts; user-approved threshold behavior).
- D14: When the configured threshold is invalid (including a reserve at or above the window), use the full positive model window for display only. Do not change Pi’s compaction behavior or settings (user-approved over rendering a meaningless percentage).
- D15: Preserve mode enforcement, mode switching and information available through `/modes`. Only the display contract changes; revise the badge and native-row checks with it (from code: `extensions/modes/index.ts:86–157`, `AGENTS.md:162–163`; user-approved D6 and D10).
- D16: R01 supersedes D11 and D13 on the denominator. Show one `ctx` bar and percentage against the full model context window. A separator within the bar marks the effective auto-compaction threshold under D12. Omit the separator for disabled, invalid or non-interior thresholds and where too narrow to place it meaningfully. No raw counts or extra meter.
- D17: R02 refines D7. The local countdown is time remaining until the reported reset, not predicted exhaustion. Show minutes only below an hour, hours alone from one hour through 24 hours, and days with hours above 24 hours. Never display zero minutes for an unexpired window.
- D18: R03 supersedes D10 on brightness only. Style all three footer rows with the brighter monochrome Pi `muted` theme token rather than `dim`. Preserve other extensions’ statuses.
- D19: R04 — Show only the largest applicable unit: whole days from 24h, whole hours from 1h, otherwise minutes. Retain expiry and nonzero minute handling. Supersedes the multi-unit presentation in D17.
- D20: R05 — Use one plain space instead of the pipe in the existing threshold slot without changing bar geometry or compaction logic. Refines D16 without changing the threshold calculation or position.
- D21: R07 supersedes D18 on brightness. Use Pi’s original monochrome `dim` style for all three footer rows. Do not change extension statuses, mode behavior, or the countdown.
- D22: R08 refines D6. Before fitting row one to the terminal, display the home directory as `~` and its descendants as `~/…` using Pi’s platform path conventions. Leave other paths, the branch, and the session name unchanged.

## Constraints
- Pi TUI display for the current user and active account. No provider or model tokens, account identifiers or credentials in rendered usage data or logs. Use existing authorized provider access only; do not forward credentials across providers. No changes to Pi settings, permissions, model limits, or transport.
- Limit the change to reusable usage data and the footer. Do not add history, budget controls, new commands or notifications. No migration of session data. Keep normal Pi work independent of usage fetch success.
- No project strategy file at `docs/strategy.md` at planning time; no strategy constraints applied.

## Deferred
- None.

## Assumptions
- None.

## Phase tracking

| Phase | Goal | Status |
|-------|------|--------|
| P1 | Show compaction-aware context and mode in the responsive footer | Done |
| P2 | Show the active provider’s available session usage or balance | Done |

## Phases

### P1 — Compaction-aware footer

**Goal:** Give Pi users a single accurate context indicator and legible mode alongside existing session information.

**Why this slice:** The footer works on every provider without depending on network access.

**Review:** logic

**Work (vertical):**
- Expose structured numeric context usage independently of rendering. Recompute for the current session, model, effective settings and compaction state. Use D11–D14. Unknown token counts after compaction must not become a false zero or stale percentage.
- Compose the three rows once, keeping usage data, mode enforcement, and presentation separate. Preserve the directory, git branch, session name, accumulated session stats, active model, provider and thinking level as space permits. Preserve other extension statuses and a usable native fallback if the custom footer fails. Do not install competing footers.
- Render a dim `ctx` bar and percent with plain right-aligned `work` or `ask` per D10. Keep bars within bounds when a turn crosses the threshold; handle narrow terminals without wrapping. Retain `/modes` diagnostics.
- Cover threshold precedence, disabled/invalid/unknown states, model changes, compact and full layouts and mode changes with deterministic checks. Update extension registration, user docs, concepts and repo guidance to reflect the new footer ownership and checks.

**Done when:** The footer shows `ctx` once against the applicable denominator, reacts to switches and compaction, and leaves mode behavior, other statuses and user settings intact.

#### QA — P1

| ID | Check | Mode | Status | Notes |
|----|-------|------|--------|-------|
| P1-Q1 | Compare the percentage to usage divided by the full model window. Check the divider against the model override, then a model using the effective default. Never show raw counts. (R01) | Manual | Done | User confirmed 2026-12-28. |
| P1-Q2 | In a disposable configuration check disabled compaction and a nonpositive threshold. Both use the full window for display; check the configuration remains unchanged. Compact and confirm no stale percentage while token usage is unknown. | Manual | Done | User confirmed 2026-12-28. |
| P1-Q3 | Toggle ask/work, inspect `/modes`, and narrow then widen the terminal. Check alignment, monochrome styling, no duplicate context, preserved extension statuses and no wrapping. | Manual | Done | User confirmed 2026-12-28. |

### P2 — Provider-aware session usage

**Goal:** Put the most relevant reported allowance beside `ctx` without blocking Pi.

**Why this slice:** This adds provider data to the working context-only experience, which also serves as the failure path.

**Review:** logic

**Work (vertical):**
- Extend reusable structured usage with provider-reported windows, reset times and balances. Verify each supported metadata or request path against the active provider, credentials and transport; do not infer quotas from token counts or plan names. Cover HTTP and WebSocket availability differences.
- Apply D4–D9. Bound and deduplicate refreshes, respect rate limits, isolate cached values by provider and account, discard stale completions after switches, and stop pending work on teardown. Expired or unavailable data is omitted without a warning. No idle network polling.
- Render only the short-term window when both exist, weekly if weekly-only, or DeepSeek’s remaining balance in its reported currency. Use local reset countdowns when known and space permits. Example: `ctx ██████░░░░ 60% · 5h ███░░░░░░░ 30% (2h14m)` with mode at right.
- Cover supported and unsupported responses, transport gaps, missing fields, timeouts, account changes, cooldown, expiry, reset and width changes with fixtures. Document the supported sources, network behavior and fallback in the package documentation.

**Done when:** Supported providers show the appropriate available data, unknown or expired usage is silent, and provider switches cannot expose another account’s data or disrupt the session.

#### QA — P2

| ID | Check | Mode | Status | Notes |
|----|-------|------|--------|-------|
| P2-Q1 | With representative Codex and Anthropic data, compare the window, used percent and countdown to the reported values. Check two-window and weekly-only cases and narrow the terminal to verify countdown then bar removal. | Manual | Done | User confirmed 2026-12-28. |
| P2-Q2 | Switch to DeepSeek and compare remaining balance and currency with the provider. Switch to an unsupported provider and check only context and mode remain on the usage row. | Manual | Done | User confirmed 2026-12-28. |
| P2-Q3 | Switch accounts during a refresh, then test failed and expired usage. Check no stale data, spinners, warnings or blocked prompts. While idle confirm countdowns advance without new network requests. | Manual | Done | User confirmed 2026-12-28. |

## Revisions

| R | Date | Class | Target | Summary | Status |
|---|------|-------|--------|---------|--------|
| R01 | 2026-12-27 | amend | P1 | Full-window context bar with a compaction divider | applied |
| R02 | 2026-12-27 | amend | P2 | Compact reset countdown units | applied |
| R03 | 2026-12-27 | amend | P1 | Brighter monochrome footer | applied |
| R04 | 2026-12-28 | amend | P2 | Show one reset unit | applied |
| R05 | 2026-12-28 | amend | P1 | Separate the context segments with a space | applied |
| R06 | 2026-12-28 | amend | P1 | Retain the existing one-column gap; no narrower visible space | dropped |
| R07 | 2026-12-28 | amend | P1 | Restore dim footer styling | applied |
| R08 | 2026-12-28 | amend | P1 | Abbreviate the home directory in row one | applied |
