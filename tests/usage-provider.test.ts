import { describe, expect, test } from "bun:test";
import { parseAnthropicHeaders, parseCodexHeaders, parseCodexUsage, fetchCodexUsage, fetchDeepSeekBalance, parseDeepSeekBalance } from "../extensions/usage/provider.ts";
import { createUsageAcquisition } from "../extensions/usage/acquisition.ts";

const body = { balance_infos: [{ currency: "USD", total_balance: "12.50" }] };
describe("provider usage", () => {
 test("parses provider windows independently and rejects malformed values", () => {
  expect(parseCodexHeaders({ "x-codex-primary-used-percent": "25", "x-codex-primary-window-minutes": "300", "x-codex-primary-reset-at": "1700000000", "x-codex-secondary-used-percent": "101", "x-codex-secondary-window-minutes": "10080" })).toEqual([{ kind: "window", minutes: 300, usedPercent: 25, resetAt: 1700000000000 }]);
  expect(parseAnthropicHeaders({ "anthropic-ratelimit-unified-5h-utilization": "0.25", "anthropic-ratelimit-unified-5h-reset": "1700000000", "anthropic-ratelimit-unified-7d-utilization": "1.1" })).toEqual([{ kind: "window", minutes: 300, usedPercent: 25, resetAt: 1700000000000 }]);
  expect(parseCodexHeaders({ "x-codex-primary-used-percent": "", "x-codex-primary-window-minutes": "300" })).toEqual([]);
 });
 test("validates balances without combining currencies", () => {
  expect(parseDeepSeekBalance(body)).toEqual({ kind: "balance", amount: 12.5, currency: "USD" });
  expect(parseDeepSeekBalance({ balance_infos: [{ currency: "USD", total_balance: "0" }] })).toEqual({ kind: "balance", amount: 0, currency: "USD" });
  expect(parseDeepSeekBalance({ balance_infos: [body.balance_infos[0], body.balance_infos[0]] })).toBeUndefined();
  expect(parseDeepSeekBalance({ balance_infos: [{ currency: "USD", total_balance: "NaN" }] })).toBeUndefined();
 });
 test("deduplicates, isolates accounts and expires", async () => {
  let clock = 0, calls = 0;
  let resolve!: (response: Response) => void;
  const fetcher = (() => { calls++; return new Promise<Response>(r => { resolve = r; }); }) as typeof fetch;
  const usage = createUsageAcquisition({ fetcher, now: () => clock, cooldownMs: 100, ttlMs: 100 });
  usage.activate({ provider: "deepseek", apiKey: "first" }); usage.refresh(); usage.refresh();
  expect(calls).toBe(1);
  usage.activate({ provider: "deepseek", apiKey: "second" });
  resolve(new Response(JSON.stringify(body))); await new Promise(r => setTimeout(r, 0));
  expect(usage.get()).toBeUndefined();
  usage.refresh(); resolve(new Response(JSON.stringify(body))); await new Promise(r => setTimeout(r, 0));
  expect(usage.get()).toEqual({ kind: "balance", amount: 12.5, currency: "USD" });
  usage.refresh(); expect(calls).toBe(2);
  clock = 101; expect(usage.get()).toBeUndefined();
  usage.dispose();
 });
});


test("Codex WebSocket fallback uses a bounded authenticated GET and parses windows", async () => {
 const payload = { rate_limit: { primary_window: { used_percent: 30, limit_window_seconds: 18000, reset_at: 2000000000 }, secondary_window: { used_percent: 80, limit_window_seconds: 604800 } } };
 const calls: any[] = [];
 const fake = (async (...args: any[]) => { calls.push(args); return new Response(JSON.stringify(payload)); }) as typeof fetch;
 // Proxy environment is controlled by the isolated test invocation.
 const signal = new AbortController().signal;
 expect(await fetchCodexUsage("fake-token", "fake-account", signal, fake)).toEqual({ kind: "windows", windows: [
  { kind: "window", minutes: 300, usedPercent: 30, resetAt: 2000000000000 }, { kind: "window", minutes: 10080, usedPercent: 80 },
 ] });
 expect(calls).toEqual([["https://chatgpt.com/backend-api/wham/usage", { method: "GET", headers: { Authorization: "Bearer fake-token", "chatgpt-account-id": "fake-account" }, signal, redirect: "error" }]]);
 expect(parseCodexUsage({ rate_limit: { primary_window: { used_percent: 101, limit_window_seconds: 18000 }, secondary_window: { used_percent: 20 } } })).toEqual([]);
 expect(await fetchCodexUsage("fake", "fake", signal, (async () => new Response("no", { status: 429 })) as typeof fetch)).toBeUndefined();
});

test("balance GET rejects unsuccessful and malformed responses", async () => {
 const signal = new AbortController().signal;
 const calls: any[] = [];
 const fake = (async (...args: any[]) => { calls.push(args); return new Response(JSON.stringify(body)); }) as typeof fetch;
 expect(await fetchDeepSeekBalance("fake", signal, fake)).toEqual({ kind: "balance", amount: 12.5, currency: "USD" });
 expect(calls[0]).toEqual(["https://api.deepseek.com/user/balance", { method: "GET", headers: { Authorization: "Bearer fake" }, signal, redirect: "error" }]);
 expect(await fetchDeepSeekBalance("fake", signal, (async () => new Response("{}")) as typeof fetch)).toBeUndefined();
 expect(await fetchDeepSeekBalance("fake", signal, (async () => new Response("", { status: 500 })) as typeof fetch)).toBeUndefined();
});

test("passive windows supersede pending requests and cooldown prevents retries", async () => {
 let now = 0, calls = 0, signal!: AbortSignal, resolve!: (r: Response) => void;
 const fetcher = ((_url, init) => { calls++; signal = init!.signal as AbortSignal; return new Promise<Response>(r => { resolve = r; }); }) as typeof fetch;
 const usage = createUsageAcquisition({ fetcher, now: () => now, cooldownMs: 100, ttlMs: 200 });
 usage.activate({ provider: "openai-codex", apiKey: "fake", accountId: "one" });
 usage.refresh();
 usage.publish([{ kind: "window", minutes: 300, usedPercent: 25 }]);
 expect(signal.aborted).toBe(true);
 resolve(new Response(JSON.stringify({ rate_limit: { primary_window: { used_percent: 90, limit_window_seconds: 18000 } } })));
 await new Promise(r => setTimeout(r, 0));
 expect(usage.get()).toEqual({ kind: "windows", windows: [{ kind: "window", minutes: 300, usedPercent: 25 }] });
 usage.refresh(); expect(calls).toBe(1);
 now = 201; expect(usage.get()).toBeUndefined(); usage.refresh(); expect(calls).toBe(2);
 usage.activate({ provider: "openai-codex", apiKey: "fake", accountId: "two" });
 expect(signal.aborted).toBe(true); expect(usage.get()).toBeUndefined();
 usage.refresh(); expect(calls).toBe(3); usage.dispose(); expect(signal.aborted).toBe(true);
});

test("cooldown survives deactivation and respects Retry-After for each account", async () => {
 let clock = 0, calls = 0;
 const fetcher = (async () => { calls++; return new Response("", { status: 429, headers: { "Retry-After": "5" } }); }) as typeof fetch;
 const usage = createUsageAcquisition({ fetcher, now: () => clock, cooldownMs: 100 });
 const first = { provider: "deepseek", apiKey: "first" };
 usage.activate(first); usage.refresh(); await new Promise(r => setTimeout(r, 0));
 usage.activate(); usage.activate(first); clock = 101; usage.refresh(); expect(calls).toBe(1);
 usage.activate({ provider: "deepseek", apiKey: "second" }); usage.refresh(); expect(calls).toBe(2);
 await new Promise(r => setTimeout(r, 0)); usage.activate(first); clock = 4999; usage.refresh(); expect(calls).toBe(2);
 clock = 5000; usage.refresh(); expect(calls).toBe(3); usage.dispose();
});

test("Retry-After HTTP dates and malformed values use the proper cooldown", async () => {
 let clock = 1_700_000_000_000, calls = 0;
 const headers = [new Date(clock + 10_000).toUTCString(), "invalid"];
 const fetcher = (async () => new Response("", { status: 429, headers: { "Retry-After": headers[calls++] } })) as typeof fetch;
 const usage = createUsageAcquisition({ fetcher, now: () => clock, cooldownMs: 1000 });
 usage.activate({ provider: "deepseek", apiKey: "first" }); usage.refresh(); await new Promise(r => setTimeout(r, 0));
 clock += 9999; usage.refresh(); expect(calls).toBe(1);
 clock++; usage.refresh(); await new Promise(r => setTimeout(r, 0)); expect(calls).toBe(2);
 clock += 999; usage.refresh(); expect(calls).toBe(2); clock++; usage.refresh(); expect(calls).toBe(3);
 usage.dispose();
});

test("timeout aborts a stalled request and ignores its late result", async () => {
 let signal!: AbortSignal, resolve!: (r: Response) => void;
 const usage = createUsageAcquisition({ timeoutMs: 5, fetcher: ((_url, init) => { signal = init!.signal as AbortSignal; return new Promise<Response>(r => { resolve = r; }); }) as typeof fetch });
 usage.activate({ provider: "deepseek", apiKey: "fake" }); usage.refresh();
 await new Promise(r => setTimeout(r, 20)); expect(signal.aborted).toBe(true);
 resolve(new Response(JSON.stringify(body))); await new Promise(r => setTimeout(r, 0));
 expect(usage.get()).toBeUndefined(); usage.dispose();
});
