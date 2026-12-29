import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import usageExtension from "../extensions/usage/index.ts";
import { contextUsage } from "../extensions/usage/context.ts";
import { createUsageFooter } from "../extensions/usage/footer.ts";
import { loginProfiles } from "../extensions/usage/profiles.ts";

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
 test("exposes full-window data without changing threshold-based fields", () => {
  expect(contextUsage(ctx(), {})).toEqual({ tokens: 40000, limit: 83616, percent: 40000 / 83616 * 100, window: 100000, windowPercent: 40, compactionThreshold: 0.83616 });
  expect(contextUsage(ctx(), { compaction: { reserveTokens: 20000, modelOverrides: { "test/model": { reserveTokens: 50000 } } } })?.compactionThreshold).toBe(0.5);
  expect(contextUsage(ctx(), { compaction: { reserveTokens: 20000 } })?.compactionThreshold).toBe(0.8);
  for (const compaction of [{ enabled: false }, { reserveTokens: 0 }, { reserveTokens: -1 }, { reserveTokens: 100000 }, { reserveTokens: NaN }]) expect(contextUsage(ctx(), { compaction })?.compactionThreshold).toBeNull();
  expect(contextUsage(ctx(null), {})?.windowPercent).toBeNull();
  expect(contextUsage(ctx(null), {})?.percent).toBeNull();
  expect(contextUsage({ ...ctx(), getContextUsage: () => ({ contextWindow: 0 }) }, {})).toBeUndefined();
 });
});

test("footer styles all main rows with dim and leaves statuses separate", () => {
 const calls: [string, string][] = [];
 const data = { getGitBranch: () => "main", getExtensionStatuses: () => new Map([["modes", "work"], ["other", "ready"]]) } as any;
 const footer = createUsageFooter(ctx(), { fg: (token: string, text: string) => { calls.push([token, text]); return `<${token}>${text}</${token}>`; } } as any, data, () => ({}), () => "work", () => { throw Error("fallback"); });
 const rows = footer.render(80);
 expect(calls.map(([token]) => token)).toEqual(["dim", "dim", "dim"]);
 expect(rows.slice(0, 3)).toEqual(calls.map(([token, text]) => `<${token}>${text}</${token}>`));
 expect(rows[2]).toContain("ctx ████░░░░ ░░ 40%");
 expect(rows.slice(3)).toEqual(["ready"]);
});

test("footer abbreviates only home and descendants before fitting", () => {
 const previousHome = process.env.HOME;
 const previousProfile = process.env.USERPROFILE;
 const home = join(process.cwd(), "home");
 const data = { getGitBranch: () => "main", getExtensionStatuses: () => new Map() } as any;
 const row = (cwd: string, width = 100) => {
  const context = ctx();
  context.sessionManager.getCwd = () => cwd;
  return createUsageFooter(context, { fg: (_: string, s: string) => s } as any, data, () => ({}), () => "work", () => { throw Error("fallback"); }).render(width)[0];
 };
 try {
  process.env.HOME = home;
  process.env.USERPROFILE = join(process.cwd(), "other-profile");
  expect(row(home)).toBe("~ (main) • name");
  expect(row(join(home, "project"))).toBe(`~${join("/", "project")} (main) • name`);
  expect(stripTerminalSequences(row(join(home, "project"), 10))).toBe("~/project ");
  expect(row(`${home}-sibling`)).toBe(`${home}-sibling (main) • name`);
  expect(row(join(process.cwd(), "elsewhere"))).toBe(`${join(process.cwd(), "elsewhere")} (main) • name`);
  delete process.env.HOME;
  process.env.USERPROFILE = home;
  expect(row(home)).toBe("~ (main) • name");
  delete process.env.USERPROFILE;
  expect(row(home)).toBe(`${home} (main) • name`);
 } finally {
  if (previousHome === undefined) delete process.env.HOME; else process.env.HOME = previousHome;
  if (previousProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = previousProfile;
 }
});

test("the login name fits whole on row one or is omitted, with no change to other rows", () => {
 const data = { getGitBranch: () => "main", getExtensionStatuses: () => new Map([["other", "ready"]]) } as any;
 const footer = (profile?: string) => createUsageFooter(ctx(), { fg: (_: string, s: string) => s } as any, data,
  () => ({}), () => "work", () => { throw Error("fallback"); }, undefined, undefined, profile);
 const plain = footer(), named = footer("team");
 expect(named.render(80)[0]).toBe("/work (main) • name".padEnd(76) + "team");
 for (let width = 1; width <= 80; width++) {
  const rows = named.render(width);
  expect(rows.slice(1)).toEqual(plain.render(width).slice(1));
  expect(visibleWidth(rows[0])).toBeLessThanOrEqual(width);
  expect(stripTerminalSequences(rows[0])).not.toMatch(/• +team$/);
  if (width < 6) expect(rows[0]).toBe(plain.render(width)[0]);
  else expect(stripTerminalSequences(rows[0])).toEndWith(" team");
 }
});

test("Usage registers a read-only interactive profiles command", async () => {
 const commands = new Map<string, any>();
 usageExtension({ registerCommand: (name: string, spec: any) => commands.set(name, spec), events: { on() {} }, on() {} } as any);
 const notes: string[] = [];
 await commands.get("profiles").handler("", { mode: "rpc", hasUI: true, ui: { notify: (s: string) => notes.push(s) } });
 expect(notes).toEqual(["/profiles requires interactive Pi."]);
});

test("login profile follows the agent directory, not cwd; status is explicit, pinned, and read-only", async () => {
 const home = mkdtempSync(join(tmpdir(), "usage-profiles-"));
 const previousRoot = process.env.PI_PROFILES_STATE_DIR;
 const helper = join(home, ".pi/profiles-bin/pi-profiles");
 const notes: string[] = [];
 let panel: any, closed = false;
 const terminal = { rows: 16 };
 const context = { mode: "tui", cwd: join(home, "external/team"), ui: {
  notify: (s: string) => notes.push(s),
  custom: (factory: Function) => {
   panel = factory({ terminal, requestRender() {} },
    { bold: (s: string) => s, fg: (_: string, s: string) => s },
    { matches: (data: string, key: string) => key === "tui.select." + data }, () => { closed = true; });
  },
 } } as any;
 const profiles = [
  { name: "default", providers: [{ id: "openai-codex", type: "oauth", token: "secret" }, { id: "deepseek", type: "api_key" }] },
  { name: "team", providers: [{ id: "openai-codex", type: "oauth" }] },
  { name: "custom", providers: [{ id: "other", type: "unknown" }, { id: "x".repeat(64), type: "api_key" }, { id: "y".repeat(64), type: "oauth" }] },
  { name: "empty", providers: [] },
  { name: "work-2", providers: null },
 ];
 const install = (dir: string, output: unknown) => {
  writeFileSync(helper, `#!/bin/sh
[ "$#" = 2 ] && [ "$1" = status ] && [ "$2" = --json ] || exit 1
[ "$PI_CODING_AGENT_DIR" = "$HOME/${dir}" ] && [ -z "$PI_PROFILES_STATE_DIR" ] || exit 1
printf '%s' '${JSON.stringify(output)}'
`, { mode: 0o700 });
 };
 const render = (): string => panel.render(80).join("\n");
 const key = (name: string) => panel.handleInput(name);
 try {
  process.env.PI_PROFILES_STATE_DIR = "";
  const main = loginProfiles(home, join(home, ".pi/agent"));
  expect(main.footerLabel()).toBeUndefined();
  await main.show(context);
  expect(notes.pop()).toContain("Profile status unavailable");
  mkdirSync(join(home, ".pi/profiles-bin"), { recursive: true });
  for (const dir of [".pi/agent", ".pi/profiles/custom", ".pi/profiles/team", "external/team"]) {
   mkdirSync(join(home, dir), { recursive: true });
  }
  symlinkSync(join(home, ".pi"), join(home, "alias"));
  const paths: [string, string | null][] = [
   [".pi/agent", "default"], ["alias/agent", "default"], ["external/team", null],
   [".pi/profiles/custom", "custom"], ["alias/profiles/team", "team"], [".pi/profiles/team", "team"],
  ];
  if (existsSync(join(home, ".PI/PROFILES/TEAM"))) paths.unshift([".PI/PROFILES/TEAM", "team"], [".PI/AGENT", "default"]);
  else {
   install(".pi/profiles/TEAM", {});
   expect(loginProfiles(home, join(home, ".pi/profiles/TEAM")).footerLabel()).toBe("custom directory");
  }
  install(".pi/profiles/team", { current: "team", profiles: profiles.slice(0, 2) });
  await loginProfiles(home, join(home, ".pi/profiles/team")).show(context);
  const first = panel.render(44);
  expect(first.join("\n")).toContain([
   "default",
   "  ✓ openai-codex    OAuth",
   "  ✓ deepseek        API key",
   "",
   "team".padEnd(38) + "active",
   "  ✓ openai-codex    OAuth",
  ].join("\n"));
  expect(first[0]).toStartWith("Pi profiles");
  expect(first.join("\n")).toMatch(/stored.*not verified/i);
  expect(first.at(-1)).toBe("↑↓ Scroll".padEnd(35) + "Esc Close");
  key("confirm");
  expect(panel.render(44)).toEqual(first);
  expect(closed).toBe(false);

  terminal.rows = 32;
  for (const [dir, current] of paths) {
   const login = loginProfiles(home, join(home, dir));
   install(dir, { current, profiles });
   const label = current ?? "custom directory";
   expect(login.footerLabel()).toBe(label);
   await login.show(context);
   expect(notes).toEqual([]);
   const overview = render();
   expect(overview.split("\n").filter(line => line.endsWith(" active"))).toEqual([label.padEnd(74) + "active"]);
   expect(overview).not.toContain(home);
   if (current === null) expect(overview).toContain("not inspected");
   expect(overview).toContain("empty\n  No stored providers");
   expect(overview).toContain("work-2\n  Stored providers unavailable");
   expect(overview).toMatch(/  ✓ other +unknown/);
   expect(overview).not.toContain("secret");
  }
  for (let width = 1; width <= 80; width++) {
   expect(panel.render(width).every((s: string) => visibleWidth(s) <= width)).toBe(true);
  }
  terminal.rows = 9;
  const lines: string[] = [];
  for (let i = 0; i < 100; i++) {
   const frame = panel.render(9);
   expect(frame).toHaveLength(3);
   lines.push(stripTerminalSequences(frame[1]).trim());
   key("down");
  }
  expect(lines).toContain("API key");
  expect(lines).toContain("OAuth");
  expect(lines.join("").replaceAll(" ", "")).toContain(
   "default✓openai-codexOAuth✓deepseekAPIkeyteamactive✓openai-codexOAuthcustom✓otherunknown✓" +
   "x".repeat(64) + "APIkey✓" + "y".repeat(64) + "OAuthemptyNostoredproviderswork-2Storedprovidersunavailable");
  const bottom = panel.render(9);
  key("up");
  expect(panel.render(9)).not.toEqual(bottom);
  terminal.rows = 32;
  expect(panel.render(96).join("\n")).toContain("  ✓ " + "x".repeat(64) + "    API key");
  expect(render()).toContain("default\n");
  key("cancel");
  expect(closed).toBe(true);

  panel = undefined;
  install("external/team", { current: "custom", profiles });
  await loginProfiles(home, join(home, "external/team")).show(context);
  expect(notes.pop()).toContain("Profile status unavailable");
  writeFileSync(helper, "#!/bin/sh\necho 'unknown profile directory' >&2\nexit 1\n");
  await loginProfiles(home, join(home, ".pi/profiles/team/nested")).show(context);
  expect(notes.pop()).toContain("Profile status unavailable");
  expect(panel).toBeUndefined();
  const invalid = (providers: unknown) => ({ current: "default", profiles: [{ name: "default", providers }] });
  for (const output of [{ current: "team", profiles }, invalid([{ id: "bad\x1b[0m", type: "oauth" }]), invalid([{ id: "provider", type: "secret" }]), invalid({}), "secret"]) {
   install(".pi/agent", output);
   await main.show(context);
  }
  writeFileSync(helper, "#!/bin/sh\necho secret >&2\nexit 1\n");
  await main.show(context);
  expect(panel).toBeUndefined();
  expect(notes).toHaveLength(6);
  expect(notes.join(" ")).not.toContain("secret");
 } finally {
  if (previousRoot === undefined) delete process.env.PI_PROFILES_STATE_DIR; else process.env.PI_PROFILES_STATE_DIR = previousRoot;
  rmSync(home, { recursive: true, force: true });
 }
});

test("login profiles use one installation for the helper and named directories", async () => {
 const home = mkdtempSync(join(tmpdir(), "usage-install-"));
 const previousRoot = process.env.PI_PROFILES_STATE_DIR;
 const previousSentinel = process.env.PI_USAGE_TEST_SENTINEL;
 const standard = join(home, ".sassywares/pi-profiles");
 const custom = join(home, "other state");
 const legacy = join(home, ".pi/profiles");
 const notes: string[] = [];
 let panels = 0;
 const context = { mode: "tui", ui: { notify: (s: string) => notes.push(s), custom: () => { panels++; } } } as any;
 const install = (root: string) => {
  mkdirSync(join(root, "profiles/team"), { recursive: true });
  mkdirSync(join(root, "bin"));
  writeFileSync(join(root, "bin/pi-profiles"), `#!/bin/sh
[ "$1" = status ] && [ "$2" = --json ] || exit 1
[ "$PI_PROFILES_STATE_DIR" = "${root === standard ? "" : root}" ] || exit 1
IFS= read -r expected < "$HOME/expected"
[ "$PI_CODING_AGENT_DIR" = "$expected" ] || exit 1
[ -z "$PI_USAGE_TEST_SENTINEL" ] || exit 1
printf '%s' '{"current":"team","profiles":[{"name":"default","providers":[]},{"name":"team","providers":[]}]}'
`, { mode: 0o700 });
 };
 const check = async (dir: string) => {
  const before = panels;
  writeFileSync(join(home, "expected"), dir + "\n");
  const login = loginProfiles(home, dir);
  expect(login.footerLabel()).toBe("team");
  await login.show(context);
  expect(notes).toEqual([]);
  expect(panels).toBe(before + 1);
 };
 const unavailable = async () => {
  const before = panels;
  const login = loginProfiles(home, join(home, ".pi/agent"));
  expect(login.footerLabel()).toBeUndefined();
  await login.show(context);
  expect(notes.pop()).toContain("Profile status unavailable");
  expect(panels).toBe(before);
 };
 try {
  delete process.env.PI_PROFILES_STATE_DIR;
  process.env.PI_USAGE_TEST_SENTINEL = "do-not-forward";
  install(standard);
  await check(join(standard, "profiles/team"));
  expect(loginProfiles(home, join(home, ".pi/agent")).footerLabel()).toBe("default");
  mkdirSync(join(home, ".pi/profiles-bin"), { recursive: true });
  writeFileSync(join(home, ".pi/profiles-bin/pi-profiles"), '#!/bin/sh\ntouch "$HOME/wrong-helper"\n', { mode: 0o700 });
  const legacyConfig = join(home, ".pi/profiles.json");
  const config = join(standard, "config.json");
  const profiles = join(standard, "profiles");
  // A new bin with unmigrated data, then a migration and completed rollback.
  renameSync(profiles, legacy);
  writeFileSync(legacyConfig, '{"profiles":{"team":{"directories":["~/project"]}}}');
  await check(join(legacy, "team"));
  process.env.PI_PROFILES_STATE_DIR = standard;
  await unavailable();
  delete process.env.PI_PROFILES_STATE_DIR;
  writeFileSync(config, "{}");
  await unavailable();
  rmSync(config);
  for (let i = 0; i < 2; i++) {
   renameSync(legacy, profiles);
   renameSync(legacyConfig, config);
   symlinkSync(profiles, legacy);
   await check(join(legacy, "team"));
   await check(join(profiles, "team"));
   if (i === 0) {
    rmSync(legacy);
    renameSync(profiles, legacy);
    renameSync(config, legacyConfig);
    await check(join(legacy, "team"));
    expect(loginProfiles(home, join(profiles, "team")).footerLabel()).toBe("custom directory");
   }
  }
  rmSync(legacy);
  mkdirSync(legacy);
  symlinkSync(join(standard, "profiles/team"), join(legacy, "team"));
  await check(join(legacy, "team"));
  rmSync(join(legacy, "team"));
  mkdirSync(join(legacy, "team"));
  expect(loginProfiles(home, join(legacy, "team")).footerLabel()).toBe("custom directory");

  process.env.PI_PROFILES_STATE_DIR = custom;
  await unavailable();
  install(custom);
  expect(loginProfiles(home, join(standard, "profiles/team")).footerLabel()).toBe("custom directory");
  expect(loginProfiles(home, join(legacy, "team")).footerLabel()).toBe("custom directory");
  await check(join(custom, "profiles/team"));
  process.env.PI_PROFILES_STATE_DIR = "~/other state";
  await check(join(custom, "profiles/team"));
  const colon = join(home, "bad:state");
  symlinkSync(custom, colon);
  for (const invalid of ["other state", "./other state", "~someone/state", colon, "~/bad:state",
                         custom + "/../other state", "~/other state/../other state"]) {
   process.env.PI_PROFILES_STATE_DIR = invalid;
   await unavailable();
  }
  process.env.PI_PROFILES_STATE_DIR = "";
  await check(join(standard, "profiles/team"));
  rmSync(join(standard, "bin/pi-profiles"));
  await unavailable();
  writeFileSync(join(standard, "bin/pi-profiles"), "#!/bin/sh\nexit 1\n", { mode: 0o600 });
  await unavailable();
  expect(existsSync(join(home, "wrong-helper"))).toBe(false);
 } finally {
  if (previousSentinel === undefined) delete process.env.PI_USAGE_TEST_SENTINEL; else process.env.PI_USAGE_TEST_SENTINEL = previousSentinel;
  if (previousRoot === undefined) delete process.env.PI_PROFILES_STATE_DIR; else process.env.PI_PROFILES_STATE_DIR = previousRoot;
  rmSync(home, { recursive: true, force: true });
 }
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


test("context gap marks a boundary without hiding filled cells", () => {
 const data = { getGitBranch: () => undefined, getExtensionStatuses: () => new Map() } as any;
 const row = (tokens: number | null, compaction: any, width = 80) => createUsageFooter(ctx(tokens), { fg: (_: string, s: string) => s } as any, data, () => ({ compaction }), () => "", () => { throw Error("fallback"); }).render(width)[2];
 expect(row(40000, {})).toContain("ctx ████░░░░ ░░ 40%");
 expect(row(95000, { reserveTokens: 6000 })).toContain("ctx █████████ █ 95%");
 expect(row(40000, { reserveTokens: 50000 })).toContain("ctx ████░ ░░░░░ 40%");
 expect(row(40000, { enabled: false })).toContain("ctx ████░░░░░░ 40%");
 expect(row(40000, { reserveTokens: 100000 })).toContain("ctx ████░░░░░░ 40%");
 expect(row(null, {})).toContain("ctx ?");
 for (let width = 1; width <= 40; width++) expect(visibleWidth(row(95000, { reserveTokens: 6000 }, width))).toBeLessThanOrEqual(width);
 expect(row(95000, { reserveTokens: 6000 }, 9).trim()).toBe("ctx █ 95%");
});

test("provider footer prioritizes windows, countdown and compact widths", () => {
 const data = { getGitBranch: () => undefined, getExtensionStatuses: () => new Map() } as any;
 let provider: import("../extensions/usage/footer.ts").ProviderUsage | undefined = {
  shortTerm: { label: "5h", percent: 30, resetAt: Date.now() + 134 * 60000 },
  weekly: { label: "week", percent: 90 },
 };
 const footer = createUsageFooter(ctx(), { fg: (_: string, s: string) => s } as any, data, () => ({ compaction: { enabled: false } }), () => "work", () => { throw Error("fallback"); }, () => provider);
 const row = (width: number) => footer.render(width)[2];
 expect(row(80)).toContain("5h ███░░░░░░░ 30% (2h)");
 expect(row(80)).not.toContain("week");
 expect(row(43)).toContain("5h ███░░░░░░░ 30%");
 expect(row(43)).not.toContain("(2h)");
 for (let width = 1; width <= 80; width++) expect(visibleWidth(row(width))).toBeLessThanOrEqual(width);
 provider = { weekly: { label: "week", percent: 90 } };
 expect(row(80)).toContain("week █████████░ 90%");
 provider = { shortTerm: { label: "5h", percent: 30, resetAt: Date.now() - 1 }, balance: { amount: 12.5, currency: "USD" } };
 expect(row(80)).toContain("12.5 USD");
 provider = undefined;
 expect(row(80)).not.toContain("USD");
});

test("reset countdown uses real-duration boundaries and preserves width priority", () => {
 const data = { getGitBranch: () => undefined, getExtensionStatuses: () => new Map() } as any;
 const originalNow = Date.now;
 const now = 1_800_000_000_000;
 Date.now = () => now;
 try {
  let resetAt: number | undefined;
  const footer = createUsageFooter(ctx(), { fg: (_: string, s: string) => s } as any, data, () => ({ compaction: { enabled: false } }), () => "work", () => { throw Error("fallback"); }, () => ({ weekly: { label: "week", percent: 30, resetAt } }));
  const row = (width = 80) => footer.render(width)[2];
  for (const [remaining, expected] of [[1, "1m"], [60000, "1m"], [60001, "2m"], [3599999, "60m"], [3600000, "1h"], [8040000, "2h"], [86399999, "23h"], [86400000, "1d"], [86400001, "1d"], [367200000, "4d"], [522000000, "6d"]] as const) {
   resetAt = now + remaining;
   expect(row()).toContain(`(${expected})`);
  }
  resetAt = now + 367200000;
  expect(row(80)).toContain("(4d)");
  expect(row(45)).toBe("ctx ████░░░░░░ 40% · week ███░░░░░░░ 30% work");
  expect(row(44)).toBe("ctx ████░░░░░ 40% · week ███░░░░░░ 30%  work");
  expect(row(50)).toBe("ctx ████░░░░░░ 40% · week ███░░░░░░░ 30% (4d) work");
  expect(row(49)).not.toContain("(4d)");
  for (let width = 1; width <= 80; width++) expect(visibleWidth(row(width))).toBeLessThanOrEqual(width);
  resetAt = undefined;
  expect(row()).not.toMatch(/\(\d+[mhd]/);
  resetAt = now;
  expect(row()).not.toContain("week");
 } finally {
  Date.now = originalNow;
 }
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
 usageExtension({ ...pi, registerCommand() {} } as any);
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
 expect(reply.limit).toBe(83616);
 expect(reply.percent).toBe(40000 / 83616 * 100);
 expect(reply.windowPercent).toBe(40);
 expect(reply.compactionThreshold).toBe(0.83616);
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


test("Pinkshift replaces only the active virtual model label, without acquiring a physical account", () => {
 const events = new Map<string, Function>(), handlers = new Map<string, Function>();
 let redraws = 0, auth = 0, footer: any;
 const pi = {
  events: { on: (name: string, fn: Function) => events.set(name, fn), emit: () => {} },
  on: (name: string, fn: Function) => handlers.set(name, fn), getSettings: () => ({}),
 };
 usageExtension({ ...pi, registerCommand() {} } as any);
 const context = ctx();
 context.mode = "tui";
 const general = { ...context.model, api: "pi-virtual", provider: "pinkshift", id: "general" };
 const scoped = { ...general, id: "deepseek" };
 context.model = general;
 context.modelRegistry = { getApiKeyAndHeaders: () => { auth++; return { ok: false }; } };
 context.sessionManager.getEntries = () => [{ type: "message", message: { usage: { input: 12, output: 3, cost: { total: 0.1 } } } }];
 context.ui = { setFooter: (factory: Function) => {
  footer = factory({ requestRender: () => redraws++ }, { fg: (_: string, s: string) => s }, {
   getGitBranch: () => "main", getExtensionStatuses: () => new Map([["other", "ready"]]), onBranchChange: () => () => {},
  });
 } };
 const select = (model: any) => { context.model = model; handlers.get("model_select")!({ model }, context); };
 const publish = events.get("pinkshift:selection")!;
 const auto = { scope: "general", virtualProvider: "pinkshift", virtualModel: "general", provider: "openai-codex", model: "gpt-6.3-astra", thinkingLevel: "high" };
 const deepseek = { scope: "provider", virtualProvider: "pinkshift", virtualModel: "deepseek", provider: "deepseek", model: "deepseek-flash", thinkingLevel: "medium" };
 const row = () => footer.render(100)[1].replace(/ +/g, " ");
 handlers.get("session_start")!({}, context);
 try {
  events.get("modes:change")!("ask");
  const original = footer.render(100);
  expect(row()).toBe("↑12 ↓3 $0.100 pinkshift/general • low");
  for (const invalid of [{}, { ...auto, model: 1 }, { ...auto, provider: "\x1b[31mspoof" }, { ...auto, scope: "other" }, { ...auto, thinkingLevel: "invalid" }, deepseek]) publish(invalid);
  expect(footer.render(100)).toEqual(original);
  const before = redraws;
  publish(auto);
  expect(redraws).toBe(before + 1);
  expect(row()).toBe("↑12 ↓3 $0.100 pinkshift (openai-codex/gpt-6.3-astra) • high");
  expect(footer.render(100).slice(2)).toEqual(original.slice(2));
  expect(original[2]).toEndWith("ask");
  expect(original[3]).toBe("ready");
  select(scoped);
  expect(row()).toBe("↑12 ↓3 $0.100 pinkshift/deepseek • low");
  publish(deepseek);
  publish(auto); // Late route from the previous selection.
  expect(row()).toBe("↑12 ↓3 $0.100 pinkshift/deepseek (deepseek-flash) • medium");
  for (let width = 1; width <= 80; width++) expect(footer.render(width).every((line: string) => visibleWidth(line) <= width)).toBe(true);
  expect(auth).toBe(0);
  let allowance: unknown = "not called";
  events.get("usage:allowance")!({ reply: (value: unknown) => { allowance = value; } });
  expect(allowance).toBeUndefined();
  publish(null);
  expect(row()).toEndWith("pinkshift/deepseek • low");
  publish(deepseek);
  select({ ...scoped, api: "physical" });
  publish(deepseek);
  expect(row()).toBe("↑12 ↓3 $0.100 pinkshift/deepseek • low");
  select({ ...general, provider: "pinkshift-general", id: "provider-general" });
  publish({ ...deepseek, virtualProvider: "pinkshift-general", virtualModel: "provider-general", provider: "general", thinkingLevel: "off" });
  expect(row()).toEndWith("pinkshift/general (deepseek-flash) • off");
  select(general);
  for (const reset of ["session_tree", "thinking_level_select", "session_start"]) {
   publish(auto);
   if (reset === "session_start") footer.dispose();
   handlers.get(reset)!({}, context);
   expect(footer.render(100)).toEqual(original);
  }
  publish(auto);
  select(ctx().model);
  expect(row()).toBe("↑12 ↓3 $0.100 test/model • low");
 } finally { footer.dispose(); handlers.get("session_shutdown")!(); }
});

test("delayed Codex auth preserves fallback cache and rejects stale requests", async () => {
 const handlers = new Map<string, Function>(), events = new Map<string, Function>();
 let factory!: Function, release!: (value: any) => void, delayed = false, calls = 0;
 const token = (id: string) => `x.${btoa(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: id } })).replace(/=/g, "")}.x`;
 let key = token("one");
 const previousFetch = globalThis.fetch;
 const proxies = Object.keys(process.env).filter(k => /^(https?_proxy|all_proxy)$/i.test(k)).map(k => [k, process.env[k]] as const);
 for (const [k] of proxies) delete process.env[k];
 globalThis.fetch = (async () => { calls++; return new Response(JSON.stringify({ rate_limit: { primary_window: { used_percent: 25, limit_window_seconds: 18000 } } })); }) as typeof fetch;
 const pi = { on: (name: string, fn: Function) => handlers.set(name, fn), events: { on: (name: string, fn: Function) => events.set(name, fn), emit: () => {} }, getSettings: () => ({}) };
 usageExtension({ ...pi, registerCommand() {} } as any);
 const model = { ...ctx().model, provider: "openai-codex", api: "openai-codex-responses", baseUrl: "https://chatgpt.com/backend-api" };
 const context = { ...ctx(), model, mode: "tui", modelRegistry: { isUsingOAuth: () => true, getApiKeyAndHeaders: () => delayed ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ ok: true, apiKey: key }) }, ui: { setFooter: (fn: Function) => { factory = fn; } } };
 let footer: any;
 try {
  handlers.get("session_start")!({}, context);
  footer = factory({ requestRender: () => {} }, { fg: (_: string, s: string) => s }, { getGitBranch: () => undefined, getExtensionStatuses: () => new Map(), onBranchChange: () => () => {} });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(calls).toBe(1);
  expect(footer.render(80)[2]).toContain("25%");
  delayed = true;
  const request = handlers.get("before_provider_request")!({}, context);
  expect(footer.render(80)[2]).toContain("25%");
  release({ ok: true, apiKey: key }); await request;
  handlers.get("after_provider_response")!({ status: 200, headers: {} }, context);
  expect(footer.render(80)[2]).toContain("25%");
  const changed = handlers.get("before_provider_request")!({}, context);
  key = token("two"); release({ ok: true, apiKey: key }); await changed;
  expect(footer.render(80)[2]).not.toContain("25%");
  handlers.get("after_provider_response")!({ status: 200, headers: { "x-codex-primary-used-percent": "40", "x-codex-primary-window-minutes": "300" } }, context);
  expect(footer.render(80)[2]).toContain("40%");
  const stale = handlers.get("before_provider_request")!({}, context);
  handlers.get("model_select")!({}, { ...context, model: { ...model, provider: "unsupported" } });
  release({ ok: true, apiKey: key }); await stale;
  handlers.get("after_provider_response")!({ status: 200, headers: {} }, context);
  expect(footer.render(80)[2]).not.toContain("5h");
 } finally {
  footer?.dispose(); handlers.get("session_shutdown")!(); globalThis.fetch = previousFetch;
  for (const [k, value] of proxies) if (value !== undefined) process.env[k] = value;
 }
});

test("late responses remain ambiguous across model, turn and session cleanup", async () => {
 const handlers = new Map<string, Function>();
 let factory!: Function;
 const pi = { on: (name: string, fn: Function) => handlers.set(name, fn), events: { on: () => {}, emit: () => {} }, getSettings: () => ({}) };
 usageExtension({ ...pi, registerCommand() {} } as any);
 const model = { ...ctx().model, provider: "anthropic", baseUrl: "https://api.anthropic.com" };
 const context = { ...ctx(), model, mode: "tui", modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "fake" }) }, ui: { setFooter: (fn: Function) => { factory = fn; } } };
 const makeFooter = () => factory({ requestRender: () => {} }, { fg: (_: string, s: string) => s }, { getGitBranch: () => undefined, getExtensionStatuses: () => new Map(), onBranchChange: () => () => {} });
 const response = { status: 200, headers: { "anthropic-ratelimit-unified-5h-utilization": "0.3" } };
 handlers.get("session_start")!({}, context);
 let footer = makeFooter();
 try {
  for (const cleanup of ["model_select", "turn_end", "session_start"]) {
   await handlers.get("before_provider_request")!({}, context);
   handlers.get(cleanup)!({}, context);
   if (cleanup === "session_start") { footer.dispose(); footer = makeFooter(); }
   await handlers.get("before_provider_request")!({}, context);
   handlers.get("after_provider_response")!(response, context);
   expect(footer.render(80)[2]).not.toContain("5h");
   handlers.get("after_provider_response")!(response, context);
   expect(footer.render(80)[2]).not.toContain("5h");
   await handlers.get("before_provider_request")!({}, context);
   handlers.get("after_provider_response")!(response, context);
   expect(footer.render(80)[2]).toContain("30%");
   handlers.get("model_select")!({}, context);
  }
 } finally { footer.dispose(); handlers.get("session_shutdown")!(); }
});

test("passive HTTP headers redraw the active footer and switches clear usage", async () => {
 const handlers = new Map<string, Function>(), events = new Map<string, Function>();
 let factory!: Function, redraws = 0;
 const pi = { on: (name: string, fn: Function) => handlers.set(name, fn), events: { on: (name: string, fn: Function) => events.set(name, fn), emit: () => {} }, getSettings: () => ({}) };
 usageExtension({ ...pi, registerCommand() {} } as any);
 const model = { ...ctx().model, provider: "anthropic", baseUrl: "https://api.anthropic.com" };
 const context = { ...ctx(), model, mode: "tui", modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "fake" }) }, ui: { setFooter: (fn: Function) => { factory = fn; } } };
 handlers.get("session_start")!({}, context); await Promise.resolve();
 const footer = factory({ requestRender: () => { redraws++; } }, { fg: (_: string, s: string) => s }, { getGitBranch: () => undefined, getExtensionStatuses: () => new Map(), onBranchChange: () => () => {} });
 await handlers.get("before_provider_request")!({}, context);
 const response = { status: 200, headers: { "Anthropic-RateLimit-Unified-5h-Utilization": "0.3" } };
 handlers.get("after_provider_response")!({ ...response, status: 429 }, context);
 expect(footer.render(80)[2]).not.toContain("5h");
 await handlers.get("before_provider_request")!({}, context);
 const before = redraws; handlers.get("after_provider_response")!(response, context);
 expect(redraws).toBeGreaterThan(before); expect(footer.render(80)[2]).toContain("5h ███░░░░░░░ 30%");
 expect(visibleWidth(footer.render(15)[2])).toBeLessThanOrEqual(15);
 await handlers.get("before_provider_request")!({}, context);
 handlers.get("model_select")!({}, { ...context, model: { ...model, provider: "unsupported" } });
 handlers.get("after_provider_response")!(response, context);
 expect(footer.render(80)[2]).not.toContain("5h");
 footer.dispose(); handlers.get("session_shutdown")!();
});
