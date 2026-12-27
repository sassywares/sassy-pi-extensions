import { fetchCodexUsage, fetchDeepSeekBalance, type ProviderUsage, type UsageWindow } from "./provider.ts";

export type UsageAccount = { provider: string; apiKey: string; accountId?: string };
export type UsageAcquisition = {
 /** Call whenever the active account changes, including when credentials are unavailable. */
 activate(account?: UsageAccount): void;
 /** Trigger on activity or switch; never schedules idle network polling. */
 refresh(): void;
 publish(windows: UsageWindow[]): void;
 get(): ProviderUsage | undefined;
 dispose(): void;
};

/** Own one active account at a time; credentials and cached values never leave this closure. */
export function createUsageAcquisition(options: {
 onChange?: () => void;
 fetcher?: typeof fetch;
 now?: () => number;
 cooldownMs?: number;
 ttlMs?: number;
 timeoutMs?: number;
} = {}): UsageAcquisition {
 const now = options.now ?? Date.now;
 const cooldown = options.cooldownMs ?? 60_000;
 const ttl = options.ttlMs ?? 300_000;
 const timeout = options.timeoutMs ?? 10_000;
 let account: UsageAccount | undefined;
 let value: ProviderUsage | undefined;
 let expires = 0;
 const attempts: { account: UsageAccount; nextAttempt: number }[] = [];
 let generation = 0;
 let controller: AbortController | undefined;
 let timer: ReturnType<typeof setTimeout> | undefined;
 let disposed = false;
 const clearPending = () => { controller?.abort(); controller = undefined; if (timer !== undefined) clearTimeout(timer); timer = undefined; };
 return {
  activate(next) {
   if (disposed || (account?.provider === next?.provider && account?.apiKey === next?.apiKey && account?.accountId === next?.accountId)) return;
   generation++; clearPending(); account = next && { ...next }; value = undefined; expires = 0;
   options.onChange?.();
  },
  refresh() {
   if (disposed || !account || !account.apiKey || controller) return;
   let attempt = attempts.find(item => item.account.provider === account!.provider && item.account.apiKey === account!.apiKey && item.account.accountId === account!.accountId);
   if (attempt && now() < attempt.nextAttempt) return;
   if (account.provider !== "deepseek" && !(account.provider === "openai-codex" && account.accountId)) return;
   if (account.provider === "openai-codex" && value?.kind === "windows" && now() < expires && value.windows.some(window => window.resetAt === undefined || window.resetAt > now())) return;
   if (!attempt) { attempt = { account: { ...account }, nextAttempt: 0 }; attempts.push(attempt); }
   attempt.nextAttempt = now() + cooldown;
   const current = generation;
   const abort = new AbortController();
   controller = abort;
   timer = setTimeout(() => {
    if (controller !== abort) return;
    generation++; controller = undefined; timer = undefined; abort.abort();
   }, timeout);
   const trackedAttempt = attempt;
   const fetcher: typeof fetch = async (input, init) => {
    const response = await (options.fetcher ?? fetch)(input, init);
    if (response.status === 429 && !disposed && current === generation && !abort.signal.aborted) {
     const retry = response.headers.get("retry-after")?.trim();
     if (retry) {
      const delay = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - now();
      if (Number.isFinite(delay) && delay > 0) trackedAttempt.nextAttempt = Math.max(trackedAttempt.nextAttempt, now() + delay);
     }
    }
    return response;
   };
   const request = account.provider === "deepseek"
    ? fetchDeepSeekBalance(account.apiKey, abort.signal, fetcher)
    : fetchCodexUsage(account.apiKey, account.accountId!, abort.signal, fetcher);
   void request.then(result => {
    if (disposed || current !== generation || abort.signal.aborted || !result) return;
    value = result; expires = now() + ttl; options.onChange?.();
   }).catch(() => {}).finally(() => {
    if (controller === abort) { controller = undefined; if (timer !== undefined) clearTimeout(timer); timer = undefined; }
   });
  },
  publish(windows) {
   if (disposed || !account || !windows.length) return;
   generation++; clearPending(); value = { kind: "windows", windows }; expires = now() + ttl; options.onChange?.();
  },
  get() { return !disposed && value && now() < expires ? value : undefined; },
  dispose() { if (disposed) return; disposed = true; generation++; clearPending(); account = undefined; value = undefined; attempts.length = 0; },
 };
}
