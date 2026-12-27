import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { ExtensionContext, ReadonlyFooterDataProvider, Theme } from "@earendil-works/pi-coding-agent";
import { contextUsage } from "./context.ts";

function fit(text: string, width: number): string { return width > 0 ? truncateToWidth(text, width, "") : ""; }
function clean(text: string): string { return stripTerminalSequences(text).replace(/[\x00-\x20\x7f]+/g, " ").trim(); }
function number(n: number): string { return n < 1000 ? String(n) : n < 10000 ? `${(n / 1000).toFixed(1)}k` : n < 1000000 ? `${Math.round(n / 1000)}k` : `${(n / 1000000).toFixed(1)}M`; }
function aligned(left: string, right: string, width: number): string {
 right = fit(right, width);
 const rightWidth = visibleWidth(right);
 const room = Math.max(0, width - rightWidth - (left && right ? 1 : 0));
 left = fit(left, room);
 return left + " ".repeat(Math.max(0, width - visibleWidth(left) - rightWidth)) + right;
}

export function createUsageFooter(ctx: ExtensionContext, theme: Theme, data: ReadonlyFooterDataProvider, settings: () => unknown, mode: () => string | undefined, onError: () => void) {
 let failed = false;
 return {
  invalidate() {},
  render(width: number): string[] {
   if (failed || width <= 0) return [];
   try {
    const manager = ctx.sessionManager;
    const branch = data.getGitBranch();
    const name = manager.getSessionName();
    const location = clean(`${manager.getCwd()}${branch ? ` (${branch})` : ""}${name ? ` • ${name}` : ""}`);
    const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    for (const entry of manager.getEntries()) {
     const u = entry.type === "message" ? (entry.message as any).usage : (entry as any).usage;
     if (!u) continue;
     for (const key of ["input", "output", "cacheRead", "cacheWrite"] as const) totals[key] += u[key] || 0;
     totals.cost += u.cost?.total || 0;
    }
    const stats = [totals.input && `↑${number(totals.input)}`, totals.output && `↓${number(totals.output)}`, totals.cacheRead && `R${number(totals.cacheRead)}`, totals.cacheWrite && `W${number(totals.cacheWrite)}`, totals.cost && `$${totals.cost.toFixed(3)}`].filter(Boolean).join(" ");
    const model = ctx.model ? `${ctx.model.provider}/${ctx.model.id}${ctx.model.reasoning ? ` • ${ctx.thinkingLevel || "off"}` : ""}` : "no-model";
    const usage = contextUsage(ctx, settings());
    const percent = usage?.percent;
    const value = percent == null ? "?" : `${Math.round(percent)}%`;
    const modeText = mode() ?? "";
    const available = Math.max(0, width - visibleWidth(modeText) - (modeText ? 1 : 0));
    let usageText = value;
    if (percent != null) {
     for (let size = 10; size >= 1; size--) {
      const filled = Math.round(Math.max(0, Math.min(100, percent)) / 100 * size);
      const candidate = `ctx ${"█".repeat(filled)}${"░".repeat(size - filled)} ${value}`;
      if (visibleWidth(candidate) <= available) { usageText = candidate; break; }
     }
    }
    if (usageText === value && visibleWidth(`ctx ${value}`) <= available) usageText = `ctx ${value}`;
    const rows = [fit(location, width), aligned(stats, clean(model), width), aligned(usageText, modeText, width)].map(row => theme.fg("dim", row));
    const statuses = [...data.getExtensionStatuses().entries()].filter(([key]) => key !== "modes").sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => clean(value)).join(" ");
    if (statuses) rows.push(fit(statuses, width));
    return rows;
   } catch {
    failed = true;
    onError();
    return [];
   }
  },
 };
}
