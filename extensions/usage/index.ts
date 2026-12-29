import { homedir } from "node:os";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createUsageAcquisition, type UsageAccount } from "./acquisition.ts";
import { contextUsage } from "./context.ts";
import { allowanceData, createUsageFooter, pinkshiftRoute } from "./footer.ts";
import { loginProfiles } from "./profiles.ts";
import { parseAnthropicHeaders, parseCodexHeaders } from "./provider.ts";

export default function usageExtension(pi: ExtensionAPI): void {
 const profiles = loginProfiles(homedir(), getAgentDir());
 pi.registerCommand("profiles", {
  description: "Inspect Pi login profiles and stored providers",
  handler: (_args, ctx) => profiles.show(ctx),
 });
 let current: ExtensionContext | undefined;
 let redraw: (() => void) | undefined;
 let mode: string | undefined;
 let route: ReturnType<typeof pinkshiftRoute>;
 let generation = 0, lookup = 0;
 let account: UsageAccount | undefined;
 let pending: { generation: number; model: unknown; ambiguous: boolean } | undefined;
 let outstanding = 0;
 let clock: ReturnType<typeof setInterval> | undefined;
 let acquisition: ReturnType<typeof createUsageAcquisition> | undefined;
 const stop = () => {
  route = undefined;
  generation++; lookup++; pending = undefined; account = undefined;
  if (clock) clearInterval(clock); clock = undefined;
  acquisition?.dispose(); acquisition = undefined; redraw = undefined;
 };
 const resolve = async (ctx: ExtensionContext, refresh = false) => {
  current = ctx;
  const owner = acquisition, model = ctx.model, run = ++lookup;
  if (!owner) return;
  const endpoints: Record<string, string> = { deepseek: "https://api.deepseek.com", "openai-codex": "https://chatgpt.com/backend-api", anthropic: "https://api.anthropic.com" };
  const endpoint = model && endpoints[model.provider];
  const official = (url: string | undefined) => {
   try { const u = new URL(url!); return u.origin + u.pathname.replace(/\/$/, "") === endpoint && !u.username && !u.password && !u.search && !u.hash; } catch { return false; }
  };
  let next: UsageAccount | undefined;
  try {
   if (model && endpoint && official(model.baseUrl) && (model.provider !== "openai-codex" || (model.api === "openai-codex-responses" && ctx.modelRegistry.isUsingOAuth(model)))) {
    const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
    if (auth.ok && auth.apiKey && (!auth.baseUrl || official(auth.baseUrl))) {
     let accountId: string | undefined;
     if (model.provider === "openai-codex") {
      const encoded = auth.apiKey.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")));
      const id = payload?.["https://api.openai.com/auth"]?.chatgpt_account_id;
      if (typeof id !== "string" || !id || /[\r\n]/.test(id)) throw Error("invalid account");
      accountId = id;
     }
     next = { provider: model.provider, apiKey: auth.apiKey, accountId };
    }
   }
  } catch { /* unavailable credentials */ }
  if (run !== lookup || owner !== acquisition) return false;
  if (account?.provider !== next?.provider || account?.apiKey !== next?.apiKey || account?.accountId !== next?.accountId) {
   generation++; account = next; owner.activate(next); redraw?.();
  }
  if (refresh) owner.refresh();
  return true;
 };
 pi.events.on("usage:context", (request: any) => { if (typeof request?.reply === "function") request.reply(current ? contextUsage(current, pi.getSettings()) : undefined); });
 pi.events.on("usage:allowance", (request: any) => { if (typeof request?.reply === "function") request.reply(allowanceData(acquisition?.get())); });
 pi.events.on("modes:change", (value: any) => { mode = value === "ask" || value === "work" ? value : undefined; redraw?.(); });
 pi.events.on("pinkshift:selection", value => {
  if (!redraw) return;
  const next = pinkshiftRoute(value, current?.model);
  if (!next && value !== null) return;
  route = next;
  redraw();
 });
 for (const event of ["thinking_level_select", "session_compact", "session_info_changed", "session_tree"] as const) pi.on(event, (_event, ctx) => {
  if (event === "thinking_level_select" || event === "session_tree") route = undefined;
  current = ctx; redraw?.();
 });
 pi.on("model_select", (_event, ctx) => {
  route = undefined;
  generation++; lookup++; pending = undefined; account = undefined; acquisition?.activate(); redraw?.(); void resolve(ctx, true);
 });
 pi.on("turn_start", (_event, ctx) => { void resolve(ctx, true); });
 pi.on("before_provider_request", async (_event, ctx) => {
  const overlapping = outstanding > 0;
  outstanding++;
  const marker = { generation, model: ctx.model, ambiguous: overlapping };
  pending = marker;
  const resolved = await resolve(ctx);
  if (pending === marker) {
   if (resolved) marker.generation = generation;
   else marker.ambiguous = true;
  }
 });
 pi.on("after_provider_response", (event, ctx) => {
  const request = pending; pending = undefined;
  if (outstanding > 0) outstanding--;
  if (!request || request.ambiguous || request.generation !== generation || request.model !== ctx.model || ctx.model !== current?.model || event.status < 200 || event.status >= 300) return;
  const parser = ctx.model?.provider === "openai-codex" ? parseCodexHeaders : ctx.model?.provider === "anthropic" ? parseAnthropicHeaders : undefined;
  if (!parser) return;
  const headers = Object.fromEntries(Object.entries(event.headers).map(([key, value]) => [key.toLowerCase(), value]));
  const windows = parser(headers);
  acquisition?.publish(windows);
 });
 pi.on("turn_end", (_event, ctx) => { pending = undefined; void resolve(ctx, true); redraw?.(); });
 pi.on("session_start", (_event, ctx) => {
  stop(); current = ctx;
  if (ctx.mode !== "tui") return;
  pi.events.emit("modes:request", {});
  try {
   ctx.ui.setFooter((tui, theme, data) => {
    stop(); current = ctx;
    acquisition = createUsageAcquisition({ onChange: () => redraw?.() });
    redraw = () => tui.requestRender();
    clock = setInterval(() => redraw?.(), 60_000);
    void resolve(ctx, true);
    const unsubscribe = data.onBranchChange(redraw);
    return { ...createUsageFooter(ctx, theme, data, () => pi.getSettings(), () => mode, () => {
     stop(); queueMicrotask(() => ctx.ui.setFooter(undefined));
    }, () => {
     const value = allowanceData(acquisition?.get());
     if (value?.kind === "balance") return { balance: { amount: value.amount, currency: value.currency } };
     const sorted = value?.kind === "windows" ? value.windows.sort((a, b) => a.minutes - b.minutes) : [];
     const map = (w: typeof sorted[number]) => ({ label: w.minutes % 1440 === 0 ? `${w.minutes / 1440}d` : w.minutes % 60 === 0 ? `${w.minutes / 60}h` : `${w.minutes}m`, percent: w.usedPercent, resetAt: w.resetAt });
     if (sorted.length) return sorted[0].minutes >= 10080 ? { weekly: map(sorted[0]) } : { shortTerm: map(sorted[0]) };
    }, () => route, profiles.footerLabel()), dispose() { unsubscribe(); stop(); } };
   });
  } catch { stop(); ctx.ui.setFooter(undefined); }
 });
 pi.on("session_shutdown", () => { stop(); current = undefined; });
}
