import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { contextUsage } from "./context.ts";
import { createUsageFooter } from "./footer.ts";

/** Context data is also available through the synchronous usage:context event. */
export default function usageExtension(pi: ExtensionAPI): void {
 let current: ExtensionContext | undefined;
 let redraw: (() => void) | undefined;
 let mode: string | undefined;
 pi.events.on("usage:context", (request: any) => {
  if (typeof request?.reply === "function") request.reply(current ? contextUsage(current, pi.getSettings()) : undefined);
 });
 pi.events.on("modes:change", (value: any) => { mode = value === "ask" || value === "work" ? value : undefined; redraw?.(); });
 for (const event of ["model_select", "thinking_level_select", "turn_end", "session_compact", "session_info_changed", "session_tree"] as const) {
  pi.on(event, (_event, ctx) => { current = ctx; redraw?.(); });
 }
 pi.on("session_start", (_event, ctx) => {
  current = ctx;
  if (ctx.mode !== "tui") return;
  pi.events.emit("modes:request", {});
  try {
   ctx.ui.setFooter((tui, theme, data) => {
    redraw = () => tui.requestRender();
    const unsubscribe = data.onBranchChange(redraw);
    return { ...createUsageFooter(ctx, theme, data, () => pi.getSettings(), () => mode, () => {
     redraw = undefined;
     queueMicrotask(() => ctx.ui.setFooter(undefined));
    }), dispose() { unsubscribe(); redraw = undefined; } };
   });
  } catch { ctx.ui.setFooter(undefined); }
 });
 pi.on("session_shutdown", () => { current = undefined; redraw = undefined; });
}
