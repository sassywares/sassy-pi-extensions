export type UsageWindow = { kind: "window"; minutes: number; usedPercent: number; resetAt?: number };
export type ProviderUsage =
 | { kind: "balance"; amount: number; currency: string }
 | { kind: "windows"; windows: UsageWindow[] };

function numberField(value: unknown): number | undefined {
 if (typeof value !== "string" && typeof value !== "number") return;
 if (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value)) return;
 const number = Number(value);
 return Number.isFinite(number) ? number : undefined;
}

function windowUsage(percent: unknown, minutes: unknown, reset: unknown, scale = 1): UsageWindow | undefined {
 const usedPercent = numberField(percent), duration = numberField(minutes), resetSeconds = numberField(reset);
 if (usedPercent === undefined || usedPercent < 0 || usedPercent * scale > 100 || duration === undefined || duration <= 0) return;
 if (reset !== undefined && (resetSeconds === undefined || resetSeconds <= 0 || !Number.isSafeInteger(resetSeconds * 1000))) return;
 return { kind: "window", minutes: duration, usedPercent: usedPercent * scale, ...(resetSeconds === undefined ? {} : { resetAt: resetSeconds * 1000 }) };
}

/** Parse only complete, independently valid windows from normalized response headers. */
export function parseCodexHeaders(headers: Record<string, string>): UsageWindow[] {
 return ["primary", "secondary"].flatMap(name => {
  const prefix = `x-codex-${name}-`;
  const window = windowUsage(headers[prefix + "used-percent"], headers[prefix + "window-minutes"], headers[prefix + "reset-at"]);
  return window ? [window] : [];
 });
}

export function parseAnthropicHeaders(headers: Record<string, string>): UsageWindow[] {
 return ([ ["5h", 300], ["7d", 10080] ] as const).flatMap(([name, minutes]) => {
  const prefix = `anthropic-ratelimit-unified-${name}-`;
  const window = windowUsage(headers[prefix + "utilization"], minutes, headers[prefix + "reset"], 100);
  return window ? [window] : [];
 });
}

export function parseCodexUsage(body: unknown): UsageWindow[] {
 const rate = (body as any)?.rate_limit;
 return [rate?.primary_window, rate?.secondary_window].flatMap(entry => {
  if (!entry || typeof entry !== "object") return [];
  const seconds = numberField(entry.limit_window_seconds);
  const window = windowUsage(entry.used_percent, seconds === undefined ? undefined : seconds / 60, entry.reset_at);
  return window ? [window] : [];
 });
}

export async function fetchCodexUsage(apiKey: string, accountId: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<ProviderUsage | undefined> {
 // Do not send the bearer token through an explicitly configured proxy.
 if (Object.keys(process.env).some(key => /^(https?_proxy|all_proxy)$/i.test(key) && process.env[key])) return;
 const response = await fetcher("https://chatgpt.com/backend-api/wham/usage", {
  method: "GET", headers: { Authorization: `Bearer ${apiKey}`, "chatgpt-account-id": accountId }, signal, redirect: "error",
 });
 if (!response.ok) return;
 const windows = parseCodexUsage(await response.json());
 return windows.length ? { kind: "windows", windows } : undefined;
}

/** DeepSeek reports multiple currencies; do not add unlike balances together. */
export function parseDeepSeekBalance(body: unknown): ProviderUsage | undefined {
 if (!body || typeof body !== "object") return;
 const entries = (body as { balance_infos?: unknown }).balance_infos;
 if (!Array.isArray(entries) || entries.length !== 1) return;
 const entry = entries[0];
 if (!entry || typeof entry !== "object" || typeof entry.currency !== "string" || !/^[A-Z]{3}$/.test(entry.currency)) return;
 if (typeof entry.total_balance !== "string") return;
 const amount = numberField(entry.total_balance);
 if (amount === undefined) return;
 return { kind: "balance", amount, currency: entry.currency };
}

/** HTTP request only to DeepSeek's documented origin, never to a model's arbitrary base URL. */
export async function fetchDeepSeekBalance(apiKey: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<ProviderUsage | undefined> {
 const response = await fetcher("https://api.deepseek.com/user/balance", {
  method: "GET", headers: { Authorization: `Bearer ${apiKey}` }, signal, redirect: "error",
 });
 if (!response.ok) return;
 return parseDeepSeekBalance(await response.json());
}
