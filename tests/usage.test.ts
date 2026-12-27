import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import usageExtension from "../extensions/usage/index.ts";
import { contextUsage } from "../extensions/usage/context.ts";
import { createUsageFooter } from "../extensions/usage/footer.ts";

const ctx = (tokens: number | null = 40000) => ({
 model: { provider: "test", id: "model", contextWindow: 100000, reasoning: true }, thinkingLevel: "low",
 getContextUsage: () => ({ tokens, contextWindow: 100000, percent: tokens === null ? null : tokens / 1000 }),
 sessionManager: { getCwd: () => "/work", getSessionName: () => "name", getEntries: () => [] },
} as any);

describe("context pressure", () => {
 test("uses effective reserves, overrides and disabled compaction", () => {
  expect(contextUsage(ctx(), {})?.limit).toBe(83616);
  expect(contextUsage(ctx(), { compaction: { reserveTokens: 20000, modelOverrides: { "test/model": { reserveTokens: 50000 } } } })?.percent).toBe(80);
  expect(contextUsage(ctx(), { compaction: { enabled: false } })?.percent).toBe(40);
  expect(contextUsage(ctx(), { compaction: { reserveTokens: 20000 } })?.limit).toBe(80000);
  for (const reserveTokens of [-1, 100000, 100001, 1.5, NaN, Infinity]) expect(contextUsage(ctx(), { compaction: { reserveTokens } })?.limit).toBe(100000);
 });
 test("unknown stays unknown", () => expect(contextUsage(ctx(null), {})?.percent).toBeNull());
});

test("footer keeps statuses and fits narrow widths", () => {
 const data = { getGitBranch: () => "main", getExtensionStatuses: () => new Map([["modes", "work"], ["other", "ready"]]) } as any;
 const footer = createUsageFooter(ctx(), { fg: (_: string, s: string) => s } as any, data, () => ({ compaction: { enabled: false } }), () => "work", () => { throw Error("fallback"); });
 expect(footer.render(80).join("\n")).toContain("ctx ████░░░░░░ 40%");
 expect(footer.render(80).at(-1)).toBe("ready");
 expect(footer.render(12).every(line => visibleWidth(line) <= 12)).toBe(true);
 const colored = createUsageFooter(ctx(), { fg: (_: string, s: string) => s } as any, { ...data, getExtensionStatuses: () => new Map([["other", "\x1b[31mready\x1b[0m"]]) }, () => ({}), () => "work", () => { throw Error("fallback"); });
 expect(colored.render(80).at(-1)).toBe("ready");
 const row = (width: number) => footer.render(width)[2];
 expect(row(23)).toContain("ctx ████░░░░░░ 40%");
 expect(row(15)).toContain("40% work");
 expect(row(15)).toContain("█");
 expect(row(8)).toBe("40% work");
 for (let width = 1; width <= 30; width++) expect(visibleWidth(row(width))).toBeLessThanOrEqual(width);
});


test("lifecycle requests mode, redraws and restores native footer on failure", async () => {
 const events = new Map<string, Function>();
 const handlers = new Map<string, Function>();
 let requests = 0, redraws = 0, unsubscribed = 0;
 let factory: Function | undefined, native = 0;
 const pi = {
  events: { on: (name: string, fn: Function) => events.set(name, fn), emit: (name: string) => { if (name === "modes:request") { requests++; events.get("modes:change")?.("work"); } } },
  on: (name: string, fn: Function) => handlers.set(name, fn), getSettings: () => ({}),
 };
 usageExtension(pi as any);
 const context = { ...ctx(), mode: "tui", ui: { setFooter: (fn: Function | undefined) => { if (fn) factory = fn; else native++; } } };
 handlers.get("session_start")?.({}, context);
 expect(requests).toBe(1);
 const data = { getGitBranch: () => "main", getExtensionStatuses: () => new Map(), onBranchChange: () => () => { unsubscribed++; } };
 const footer = factory!({ requestRender: () => { redraws++; } }, { fg: (_: string, s: string) => s }, data);
 expect(footer.render(80)[2]).toContain("work");
 events.get("modes:change")?.("ask");
 expect(footer.render(80)[2]).toContain("ask");
 handlers.get("model_select")?.({}, context);
 handlers.get("session_compact")?.({}, context);
 expect(redraws).toBe(3);
 let reply: any;
 events.get("usage:context")?.({ reply: (value: any) => { reply = value; } });
 expect(reply.tokens).toBe(40000);
 data.getGitBranch = () => { throw Error("failed"); };
 expect(footer.render(80)).toEqual([]);
 await Promise.resolve();
 expect(native).toBe(1);
 footer.dispose();
 expect(unsubscribed).toBe(1);
 handlers.get("session_shutdown")?.();
 events.get("usage:context")?.({ reply: (value: any) => { reply = value; } });
 expect(reply).toBeUndefined();
});
