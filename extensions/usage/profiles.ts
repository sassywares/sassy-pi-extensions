import { execFile } from "node:child_process";
import { accessSync, constants, lstatSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

const run = promisify(execFile);
const externalLabel = "custom directory";
const methods = { oauth: "OAuth", api_key: "API key", unknown: "unknown" };
type Provider = { id: string; method: string };
type Profile = { name: string; providers: Provider[] | null };

function validName(name: unknown): name is string {
 return typeof name === "string" && /^[a-z0-9][a-z0-9_-]{0,254}$/.test(name);
}

function sameDirectory(a: string, b: string): boolean {
 if (a === b) return true;
 try {
  const left = statSync(a, { bigint: true }), right = statSync(b, { bigint: true });
  return left.isDirectory() && right.isDirectory() && left.dev === right.dev && left.ino === right.ino;
 } catch { return false; }
}

function installation(home: string) {
 if (!isAbsolute(home)) return;
 const override = process.env.PI_PROFILES_STATE_DIR;
 if (override && (override.includes(":") || override.split("/").includes("..") ||
     (!isAbsolute(override) && !override.startsWith("~/")))) return;
 const standard = join(home, ".sassywares/pi-profiles");
 const root = override?.startsWith("~/") ? join(home, override.slice(2)) : override || standard;
 const helper = join(root, "bin/pi-profiles");
 const profiles = join(root, "profiles");
 const legacy = join(home, ".pi/profiles");
 const entry = (path: string) => lstatSync(path, { throwIfNoEntry: false });
 try {
  if (!override && !entry(root)) {
   return { helper: join(home, ".pi/profiles-bin/pi-profiles"), profiles: legacy };
  }
  // Installing the new bin does not migrate the store. Rollback leaves it installed too.
  if (!override || resolve(root).toLowerCase() === standard.toLowerCase()) {
   const config = entry(join(home, ".pi/profiles.json"));
   if (config) {
    if (override || !config.isFile() || entry(join(root, "config.json")) || entry(profiles) ||
        entry(legacy)?.isSymbolicLink()) return;
    return { helper, profiles: legacy };
   }
  }
 } catch { return; }
 return { helper, profiles, override: override ? root : undefined };
}

function executable(helper: string): boolean {
 try {
  if (!statSync(helper).isFile()) return false;
  accessSync(helper, constants.X_OK);
  return true;
 } catch { return false; }
}

function managedName(home: string, dir: string, root: string): string | null {
 if (sameDirectory(dir, join(home, ".pi/agent"))) return "default";
 const name = basename(dir).toLowerCase();
 if (name === "default" || !validName(name)) return null;
 const parent = dirname(dir);
 if (!sameDirectory(parent, root) && !sameDirectory(parent, join(home, ".pi/profiles"))) return null;
 return sameDirectory(dir, join(root, name)) ? name : null;
}

function parseStatus(stdout: string, active: string | null): Profile[] {
 const status = JSON.parse(stdout);
 if (status?.current !== active || !Array.isArray(status.profiles)) throw Error();
 const names = new Set<string>();
 const profiles: Profile[] = [];
 for (const row of status.profiles) {
  if (!validName(row?.name) || names.has(row.name)) throw Error();
  names.add(row.name);
  if (row.providers === null) {
   profiles.push({ name: row.name, providers: null });
   continue;
  }
  if (!Array.isArray(row.providers)) throw Error();
  const ids = new Set<string>();
  const providers: Provider[] = [];
  for (const provider of row.providers) {
   const { id, type } = provider;
   if (!validName(id) || id.length > 64 || ids.has(id) || typeof type !== "string" || !Object.hasOwn(methods, type)) throw Error();
   ids.add(id);
   providers.push({ id, method: methods[type as keyof typeof methods] });
  }
  profiles.push({ name: row.name, providers });
 }
 if (!names.has("default") || (active && !names.has(active))) throw Error();
 return profiles;
}

function apart(left: string, right: string, width: number) {
 const space = width - visibleWidth(left) - visibleWidth(right);
 return space > 0 ? left + " ".repeat(space) + right : undefined;
}

function overview(profiles: Profile[], active: string | null, width: number) {
 const rows: string[] = [];
 const wrap = (text: string) => wrapTextWithAnsi(text, width);
 const legend = "Stored, not verified";
 const title = apart("Pi profiles", legend, width);
 if (!title) rows.push(...wrap(legend));
 const heading = (name: string) => {
  if (rows.length) rows.push("");
  const current = name === (active ?? externalLabel);
  const line = current ? apart(name, "active", width) : undefined;
  rows.push(...wrap(line ?? name));
  if (current && !line) rows.push(...wrap("active".padStart(width)));
 };
 if (active === null) {
  heading(externalLabel);
  rows.push(...wrap("  Store not inspected"));
 }
 const longest = Math.max(0, ...profiles.flatMap(p => p.providers?.map(({ id }) => id.length) ?? []));
 const prefix = width > 4 ? "  ✓ " : "✓ ";
 const indent = visibleWidth(prefix);
 const column = Math.min(longest + 4, width - indent - Math.max(...Object.values(methods).map(visibleWidth)));
 for (const { name, providers } of profiles) {
  heading(name);
  if (!providers?.length) rows.push(...wrap(providers ? "  No stored providers" : "  Stored providers unavailable"));
  for (const { id, method } of providers ?? []) {
   if (id.length < column) {
    rows.push(prefix + id.padEnd(column) + method);
    continue;
   }
   if (width <= indent) rows.push("✓", ...wrap(id));
   else wrapTextWithAnsi(id, width - indent).forEach((part, i) => rows.push((i ? " ".repeat(indent) : prefix) + part));
   rows.push(...wrap(method.padStart(Math.min(width, method.length + indent))));
  }
 }
 return { title: title ?? "Pi profiles", rows };
}

async function inspect(ctx: ExtensionCommandContext, profiles: Profile[], active: string | null) {
 await ctx.ui.custom<void>((tui, theme, keys, done) => {
  let offset = 0, limit = 0, columns = 0;
  let layout: ReturnType<typeof overview>;
  return {
   invalidate() { columns = 0; },
   render(width) {
    if (width < 1) return [];
    if (columns !== width) {
     columns = width;
     layout = overview(profiles, active, width);
    }
    const { title, rows } = layout;
    const count = Math.max(1, tui.terminal.rows - 8);
    limit = Math.max(0, rows.length - count);
    offset = Math.min(offset, limit);
    const gap = rows.length + 2 <= count ? [""] : [];
    const hint = apart("↑↓ Scroll", "Esc Close", width) ?? "↑↓ Esc";
    return [
     theme.bold(truncateToWidth(title, width, "…")),
     ...gap, ...rows.slice(offset, offset + count), ...gap,
     theme.fg("dim", truncateToWidth(hint, width, "…")),
    ];
   },
   handleInput(data) {
    if (keys.matches(data, "tui.select.cancel")) return done();
    const step = keys.matches(data, "tui.select.up") ? -1 : keys.matches(data, "tui.select.down") ? 1 : 0;
    if (!step) return;
    offset = Math.max(0, Math.min(limit, offset + step));
    tui.requestRender();
   },
  };
 });
}

export function loginProfiles(home: string, agentDir: string) {
 const dir = resolve(agentDir);
 const install = installation(home);
 const active = install ? managedName(home, dir, install.profiles) : null;
 return {
  footerLabel() {
   if (install && executable(install.helper)) return active ?? externalLabel;
  },
  async show(ctx: ExtensionCommandContext) {
   if (ctx.mode !== "tui") {
    if (ctx.hasUI) ctx.ui.notify("/profiles requires interactive Pi.", "warning");
    return;
   }
   let profiles: Profile[];
   try {
    if (!install || !executable(install.helper)) throw Error();
    const { stdout } = await run(install.helper, ["status", "--json"], {
     cwd: home, timeout: 3000, killSignal: "SIGKILL", maxBuffer: 256 * 1024,
     env: {
      HOME: home, PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin", PI_CODING_AGENT_DIR: dir,
      ...(install.override && { PI_PROFILES_STATE_DIR: install.override }),
     },
    });
    profiles = parseStatus(stdout, active);
   } catch {
    ctx.ui.notify("Profile status unavailable. Check your pi-profiles installation, PI_PROFILES_STATE_DIR and status --json support.", "warning");
    return;
   }
   await inspect(ctx, profiles, active);
  },
 };
}
