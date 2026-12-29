import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

const run = promisify(execFile);
const externalLabel = "custom directory";
const methods = { oauth: "OAuth", api_key: "API key", unknown: "unknown" };
type Profile = { name: string; providers: string[] | null };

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

function managedName(home: string, dir: string): string | null {
 if (sameDirectory(dir, join(home, ".pi/agent"))) return "default";
 const root = join(home, ".pi/profiles");
 const name = basename(dir).toLowerCase();
 if (name !== "default" && validName(name) && sameDirectory(dirname(dir), root) && sameDirectory(dir, join(root, name))) return name;
 return null;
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
  const providers: string[] = [];
  for (const provider of row.providers) {
   const { id, type } = provider;
   if (!validName(id) || id.length > 64 || ids.has(id) || typeof type !== "string" || !Object.hasOwn(methods, type)) throw Error();
   ids.add(id);
   providers.push(`${methods[type as keyof typeof methods]}  ${id}  stored`);
  }
  profiles.push({ name: row.name, providers });
 }
 if (!names.has("default") || (active && !names.has(active))) throw Error();
 return profiles;
}

async function inspect(ctx: ExtensionCommandContext, profiles: Profile[], active: string | null) {
 await ctx.ui.custom<void>((tui, theme, keys, done) => {
  let selected = Math.max(0, profiles.findIndex(profile => profile.name === active));
  let offset: number | undefined;
  const names = profiles.map(profile => profile.name);
  let rows = names, columns = 0;
  const details = () => {
   const providers = profiles[selected].providers;
   if (!providers) return ["Stored providers unavailable"];
   return providers.length ? providers : ["No stored providers"];
  };
  return {
   invalidate() {},
   render(width) {
    if (offset !== undefined && columns !== width) {
     columns = width;
     rows = details().flatMap(row => wrapTextWithAnsi(row, Math.max(1, width)));
     offset = Math.min(offset, rows.length - 1);
    }
    const detail = offset !== undefined;
    const index = offset ?? selected;
    const count = Math.max(1, Math.min(8, tui.terminal.rows - 8));
    const start = Math.max(0, Math.min(index - Math.floor(count / 2), rows.length - count));
    const title = detail ? `${names[selected]}  Stored providers (not verified)` :
     `Pi login profiles  Active: ${active ?? `${externalLabel} (not inspected)`}`;
    const hint = detail ? "Up/Down scroll, Esc back" : "Up/Down select, Enter inspect, Esc close";
    return [
     theme.bold(title),
     ...rows.slice(start, start + count).map((row, i) => start + i === index ? theme.fg("accent", theme.bold(row)) : row),
     theme.fg("dim", `${index + 1}/${rows.length}  ${hint}`),
    ].map(line => truncateToWidth(line, width, "…"));
   },
   handleInput(data) {
    const cancel = keys.matches(data, "tui.select.cancel");
    if (cancel || keys.matches(data, "tui.select.confirm")) {
     if (cancel && offset === undefined) return done();
     offset = offset === undefined ? 0 : undefined;
     rows = offset === undefined ? names : details();
     columns = 0;
    } else {
     const step = keys.matches(data, "tui.select.up") ? -1 : keys.matches(data, "tui.select.down") ? 1 : 0;
     if (!step) return;
     const length = rows.length;
     if (offset !== undefined) offset = (offset + step + length) % length;
     else selected = (selected + step + length) % length;
    }
    tui.requestRender();
   },
  };
 });
}

export function loginProfiles(home: string, agentDir: string) {
 const dir = resolve(agentDir);
 const active = managedName(home, dir);
 const helper = join(home, ".pi/profiles-bin/pi-profiles");
 return {
  footerLabel() {
   try {
    if (!isAbsolute(helper) || !statSync(helper).isFile()) return;
    accessSync(helper, constants.X_OK);
    return active ?? externalLabel;
   } catch { return; }
  },
  async show(ctx: ExtensionCommandContext) {
   if (ctx.mode !== "tui") {
    if (ctx.hasUI) ctx.ui.notify("/profiles requires interactive Pi.", "warning");
    return;
   }
   let profiles: Profile[];
   try {
    if (!isAbsolute(helper)) throw Error();
    const { stdout } = await run(helper, ["status", "--json"], {
     cwd: home, timeout: 3000, killSignal: "SIGKILL", maxBuffer: 256 * 1024,
     env: { HOME: home, PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin", PI_CODING_AGENT_DIR: dir },
    });
    profiles = parseStatus(stdout, active);
   } catch {
    ctx.ui.notify("Profile status unavailable. Check ~/.pi/profiles-bin/pi-profiles and its status --json support.", "warning");
    return;
   }
   await inspect(ctx, profiles, active);
  },
 };
}
