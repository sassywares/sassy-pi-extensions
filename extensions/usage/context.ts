import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

export interface ContextUsageData {
 tokens: number | null;
 limit: number;
 percent: number | null;
 window: number;
 windowPercent: number | null;
 compactionThreshold: number | null;
}

/** Compute display pressure from live Pi data; never substitute zero for unknown usage. */
export function contextUsage(ctx: Pick<ExtensionContext, "model" | "getContextUsage">, settings: any): ContextUsageData | undefined {
 const usage = ctx.getContextUsage();
 const window = usage?.contextWindow ?? ctx.model?.contextWindow;
 if (typeof window !== "number" || !Number.isFinite(window) || window <= 0) return undefined;
 const compaction = settings?.compaction;
 let limit = window;
 let compactionThreshold: number | null = null;
 if (compaction?.enabled !== false) {
  const reserve = compaction?.modelOverrides?.[`${ctx.model?.provider}/${ctx.model?.id}`]?.reserveTokens ?? compaction?.reserveTokens ?? 16384;
  if (Number.isSafeInteger(reserve) && reserve >= 0 && window - reserve > 0) {
   limit = window - reserve;
   if (limit < window) compactionThreshold = limit / window;
  }
 }
 const tokens = usage?.tokens;
 const known = typeof tokens === "number" && Number.isFinite(tokens) && tokens >= 0 ? tokens : null;
 return { tokens: known, limit, percent: known === null ? null : known / limit * 100, window, windowPercent: known === null ? null : known / window * 100, compactionThreshold };
}
