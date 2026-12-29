import { isAbsolute, relative, resolve, sep } from "node:path";
import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { ExtensionContext, ReadonlyFooterDataProvider, Theme } from "@earendil-works/pi-coding-agent";
import { contextUsage } from "./context.ts";
import type { ProviderUsage as AcquiredUsage } from "./provider.ts";

export interface ProviderUsage {
 shortTerm?: ProviderUsageWindow;
 weekly?: ProviderUsageWindow;
 balance?: { amount: number; currency: string };
}

export interface ProviderUsageWindow {
 label: string;
 percent: number;
 resetAt?: number; // Unix milliseconds
}

export type AllowanceData =
 | { kind: "windows"; windows: { minutes: number; usedPercent: number; resetAt?: number }[] }
 | { kind: "balance"; amount: number; currency: string };

/** Copy only validated, live allowance fields; never expose acquisition identity. */
export function allowanceData(value: AcquiredUsage | undefined, now = Date.now()): AllowanceData | undefined {
 if (!value) return;
 if (value.kind === "balance") {
  if (!Number.isFinite(value.amount) || value.amount < 0 || !/^[A-Z]{3}$/.test(value.currency)) return;
  return { kind: "balance", amount: value.amount, currency: value.currency };
 }
 const windows = (value.kind === "windows" ? value.windows : [value]).flatMap(window => {
  if (!Number.isFinite(window.minutes) || window.minutes <= 0 || !Number.isFinite(window.usedPercent) || window.usedPercent < 0 || window.usedPercent > 100 || (window.resetAt !== undefined && (!Number.isFinite(window.resetAt) || window.resetAt <= now))) return [];
  return [{ minutes: window.minutes, usedPercent: window.usedPercent, ...(window.resetAt === undefined ? {} : { resetAt: window.resetAt }) }];
 });
 return windows.length ? { kind: "windows", windows } : undefined;
}

function formatCwd(cwd: string): string {
 const home = process.env.HOME || process.env.USERPROFILE;
 if (!home) return cwd;
 const relativeToHome = relative(resolve(home), resolve(cwd));
 if (relativeToHome === "") return "~";
 if (relativeToHome === ".." || relativeToHome.startsWith(`..${sep}`) || isAbsolute(relativeToHome)) return cwd;
 return `~${sep}${relativeToHome}`;
}

function fit(text: string, width: number): string { return width > 0 ? truncateToWidth(text, width, "") : ""; }
function clean(text: string): string { return stripTerminalSequences(text).replace(/[\x00-\x20\x7f]+/g, " ").trim(); }
function number(n: number): string { return n < 1000 ? String(n) : n < 10000 ? `${(n / 1000).toFixed(1)}k` : n < 1000000 ? `${Math.round(n / 1000)}k` : `${(n / 1000000).toFixed(1)}M`; }
function aligned(left: string, right: string, width: number, fittedWidth?: number): string {
 right = fit(right, width);
 const rightWidth = fittedWidth ?? visibleWidth(right);
 const room = Math.max(0, width - rightWidth - (left && right ? 1 : 0));
 left = fit(left, room);
 return left + " ".repeat(Math.max(0, width - visibleWidth(left) - rightWidth)) + right;
}

/** The optional bus payload supplies display text only, never an acquisition identity. */
export function pinkshiftRoute(value: unknown, selected: ExtensionContext["model"]) {
 if (selected?.api !== "pi-virtual" || !value || typeof value !== "object") return;
 const { virtualProvider, virtualModel, scope, provider, model, thinkingLevel } = value as Record<string, unknown>;
 if (virtualProvider !== selected.provider || virtualModel !== selected.id) return;
 if (scope !== "general" && scope !== "provider") return;
 if (typeof provider !== "string" || !provider || clean(provider) !== provider ||
     typeof model !== "string" || !model || clean(model) !== model ||
     typeof thinkingLevel !== "string" || !["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(thinkingLevel)) return;
 const label = scope === "general" ? `pinkshift (${provider}/${model})` : `pinkshift/${provider} (${model})`;
 return { selected, label: `${label} • ${thinkingLevel}` };
}

export function createUsageFooter(ctx: ExtensionContext, theme: Theme, data: ReadonlyFooterDataProvider, settings: () => unknown, mode: () => string | undefined, onError: () => void, providerUsage: () => ProviderUsage | undefined = () => undefined, route: () => ReturnType<typeof pinkshiftRoute> = () => undefined, loginProfile?: string) {
 let failed = false;
 return {
  invalidate() {},
  render(width: number): string[] {
   if (failed || width <= 0) return [];
   try {
    const manager = ctx.sessionManager;
    const branch = data.getGitBranch();
    const name = manager.getSessionName();
    const place = clean(`${formatCwd(manager.getCwd())}${branch ? ` (${branch})` : ""}`);
    const profileWidth = loginProfile ? visibleWidth(loginProfile) : 0;
    const profile = loginProfile && profileWidth + 2 <= width ? loginProfile : undefined;
    const room = profile ? width - profileWidth - 1 : width;
    // Don't let a clipped title leave its bullet attached to the login name.
    const title = name && (!profile || room >= visibleWidth(place) + 4) ? ` • ${name}` : "";
    const location = clean(place + title);
    const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    for (const entry of manager.getEntries()) {
     const u = entry.type === "message" ? (entry.message as any).usage : (entry as any).usage;
     if (!u) continue;
     for (const key of ["input", "output", "cacheRead", "cacheWrite"] as const) totals[key] += u[key] || 0;
     totals.cost += u.cost?.total || 0;
    }
    const stats = [totals.input && `↑${number(totals.input)}`, totals.output && `↓${number(totals.output)}`, totals.cacheRead && `R${number(totals.cacheRead)}`, totals.cacheWrite && `W${number(totals.cacheWrite)}`, totals.cost && `$${totals.cost.toFixed(3)}`].filter(Boolean).join(" ");
    const routed = route();
    const model = routed && routed.selected === ctx.model ? routed.label :
     ctx.model ? `${ctx.model.provider}/${ctx.model.id}${ctx.model.reasoning ? ` • ${ctx.thinkingLevel || "off"}` : ""}` : "no-model";
    const usage = contextUsage(ctx, settings());
    const percent = usage?.windowPercent;
    const value = percent == null ? "?" : `${Math.round(percent)}%`;
    const modeText = mode() ?? "";
    const available = Math.max(0, width - visibleWidth(modeText) - (modeText ? 1 : 0));
    const provider = providerUsage();
    const now = Date.now();
    const validWindow = (window: ProviderUsageWindow | undefined) => window && Number.isFinite(window.percent) && (window.resetAt === undefined || (Number.isFinite(window.resetAt) && window.resetAt > now)) && clean(window.label) ? window : undefined;
    const window = validWindow(provider?.shortTerm) ?? validWindow(provider?.weekly);
    const balance = provider?.balance;
    const providerValue = window ? `${clean(window.label)} ${Math.round(window.percent)}%` : balance && Number.isFinite(balance.amount) && clean(balance.currency) ? `${balance.amount} ${clean(balance.currency)}` : "";
    const countdown = window?.resetAt === undefined ? "" : (() => {
     const remaining = window.resetAt - now;
     const hour = 3600000;
     if (remaining < hour) return ` (${Math.ceil(remaining / 60000)}m)`;
     const hours = Math.floor(remaining / hour);
     if (remaining < 24 * hour) return ` (${hours}h)`;
     return ` (${Math.floor(hours / 24)}d)`;
    })();
    const bar = (n: number, size: number, threshold?: number | null) => {
     const filled = Math.round(Math.max(0, Math.min(100, n)) / 100 * size);
     const cells = `${"█".repeat(filled)}${"░".repeat(size - filled)}`;
     if (threshold == null || size < 2) return cells;
     const slot = Math.max(1, Math.min(size - 1, Math.round(threshold * size)));
     return `${cells.slice(0, slot)} ${cells.slice(slot)}`;
    };
    let usageText = value;
    function* candidates(): Generator<string> {
    const build = (size: number, withCountdown: boolean) => {
     const context = `ctx ${percent != null && size ? `${bar(percent, size, usage?.compactionThreshold)} ` : ""}${value}`;
     const extra = window ? `${clean(window.label)} ${size ? `${bar(window.percent, size)} ` : ""}${Math.round(window.percent)}%` : providerValue;
     return `${context}${extra ? ` · ${extra}${withCountdown ? countdown : ""}` : ""}`;
    };
     if (countdown) yield build(10, true);
     for (let size = 10; size >= 0; size--) yield build(size, false);
     if (providerValue) for (let size = 10; size >= 0; size--) yield `ctx ${percent != null && size ? `${bar(percent, size, usage?.compactionThreshold)} ` : ""}${value}`;
     yield value;
    }
    for (const candidate of candidates()) {
     if (visibleWidth(candidate) <= available) { usageText = candidate; break; }
    }
    const first = profile ? aligned(location, profile, width, profileWidth) : fit(location, width);
    const rows = [first, aligned(stats, clean(model), width), aligned(usageText, modeText, width)].map(row => theme.fg("dim", row));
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
