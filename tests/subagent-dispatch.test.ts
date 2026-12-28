import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import extension from "../extensions/subagent/index";

const fixture = path.resolve(import.meta.dir, "fixtures/subagent-child.cjs");
const originalArg = process.argv[1];
const originalTelemetry = process.env.PI_SUBAGENT_TELEMETRY;
let dir: string;
let hooks: Record<string, Function>;
let events: EventEmitter;
let messages: any[];
let tool: any;
let ctx: any;

async function until(predicate: () => boolean, label: string) {
  const end = Date.now() + 4000;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${label}`);
    await Bun.sleep(10);
  }
}
const started = (name: string) => fs.existsSync(path.join(dir, `${name}.started`));
const release = (name: string) => fs.writeFileSync(path.join(dir, `${name}.release`), "");
const run = (params: any, signal = new AbortController().signal) => tool.execute("call", { agentScope: "project", ...params }, signal, undefined, ctx);
const single = (task: string) => ({ agent: "fixture", task });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dispatch-test-"));
  fs.mkdirSync(path.join(dir, ".pi/agents"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi/agents/fixture.md"), "---\nname: fixture\ndescription: test\n---\nfixture\n");
  process.argv[1] = fixture;
  process.env.PI_SUBAGENT_TELEMETRY = path.join(dir, "telemetry.jsonl");
  hooks = {}; events = new EventEmitter(); messages = [];
  extension({ events, on: (name: string, fn: Function) => { hooks[name] = fn; }, registerTool: (t: any) => { tool = t; }, getSettings: () => ({}), sendMessage: (...args: any[]) => messages.push(args) } as any);
  ctx = { cwd: dir, mode: "tui", hasUI: true, isIdle: () => true, ui: { confirm: async () => true }, isProjectTrusted: () => true };
});

afterEach(async () => {
  hooks.session_shutdown();
  await Bun.sleep(100);
  process.argv[1] = originalArg;
  if (originalTelemetry === undefined) delete process.env.PI_SUBAGENT_TELEMETRY; else process.env.PI_SUBAGENT_TELEMETRY = originalTelemetry;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("controlled child dispatch", () => {
  test("environment concurrency override is applied at module load", async () => {
    const previous = process.env.PI_SUBAGENT_CONCURRENCY;
    process.env.PI_SUBAGENT_CONCURRENCY = "1";
    try {
      const { default: overriddenExtension } = await import("../extensions/subagent/index?concurrency-override");
      overriddenExtension({ events, on: (name: string, fn: Function) => { hooks[name] = fn; }, registerTool: (t: any) => { tool = t; }, getSettings: () => ({}), sendMessage: (...args: any[]) => messages.push(args) } as any);
      await run({ tasks: [single("override-a"), single("override-b")] });
      await until(() => started("override-a"), "first override child");
      expect(started("override-b")).toBe(false);
      release("override-a");
      await until(() => started("override-b"), "queued override child");
      release("override-b");
      await until(() => messages.length === 1, "override completion");
    } finally {
      if (previous === undefined) delete process.env.PI_SUBAGENT_CONCURRENCY; else process.env.PI_SUBAGENT_CONCURRENCY = previous;
    }
  });

  test("TUI returns immediately, ignores caller abort and delivers exactly once", async () => {
    const controller = new AbortController();
    const result = await run(single("one"), controller.signal);
    expect(result.content[0].text).toContain("started");
    controller.abort();
    await until(() => started("one"), "child start");
    expect(messages).toHaveLength(0);
    release("one");
    await until(() => messages.length === 1, "completion");
    expect(messages[0][0].content).toContain("output-one");
    expect(messages[0][1]).toEqual({ triggerTurn: true });
    await Bun.sleep(100);
    expect(messages).toHaveLength(1);
  });

  test("busy outcomes wait for settlement and deliver once", async () => {
    ctx.isIdle = () => false;
    await run(single("busy"));
    await until(() => started("busy"), "busy child");
    release("busy");
    await Bun.sleep(300);
    expect(messages).toHaveLength(0);
    ctx.isIdle = () => true;
    hooks.agent_settled({}, ctx);
    expect(messages).toHaveLength(1);
    hooks.agent_settled({}, ctx);
    expect(messages).toHaveLength(1);
  });

  test("approval cannot transfer a dispatch to a replacement session", async () => {
    ctx.isProjectTrusted = () => false;
    let approve!: (value: boolean) => void;
    ctx.ui.confirm = () => new Promise<boolean>((resolve) => { approve = resolve; });
    const result = run(single("old-approval"));
    hooks.session_shutdown();
    hooks.session_start();
    approve(true);
    expect((await result).isError).toBe(true);
    expect(started("old-approval")).toBe(false);
  });

  test("print mode waits inline even with background requested", async () => {
    ctx.mode = "print";
    let done = false;
    const result = run({ ...single("print"), background: true }).then((r: any) => { done = true; return r; });
    await until(() => started("print"), "print child");
    expect(done).toBe(false);
    release("print");
    expect((await result).content[0].text).toBe("output-print");
    expect(messages).toHaveLength(0);
  });

  test("invalid single agent and profile fail before background acknowledgment", async () => {
    const unknown = await run({ agent: "missing", task: "test" });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0].text).toContain("Unknown agent");
    fs.writeFileSync(path.join(dir, ".pi/agents/profiled.md"), "---\nname: profiled\ndescription: test\nprofiles:\n  - name: known\n    model: example/model\n---\nfixture\n");
    const invalid = await run({ agent: "profiled", task: "test", profile: "missing" });
    expect(invalid.isError).toBe(true);
    expect(invalid.content[0].text).toContain("missing");
    expect(messages).toHaveLength(0);
  });

  test("a thrown child does not abort siblings and all outcomes are reported once", async () => {
    const original = fs.promises.mkdtemp;
    let calls = 0;
    (fs.promises as any).mkdtemp = async (...args: any[]) => {
      if (++calls === 1) throw new Error("injected child failure");
      return (original as any)(...args);
    };
    try {
      await run({ tasks: [single("broken"), single("survivor")] });
      await until(() => started("survivor"), "surviving child");
      expect(messages).toHaveLength(0);
      release("survivor");
      await until(() => messages.length === 1, "aggregate completion");
      expect(messages[0][0].content).toContain("1/2 succeeded");
      expect(messages[0][0].content).toContain("injected child failure");
      expect(messages[0][0].content).toContain("output-survivor");
    } finally { (fs.promises as any).mkdtemp = original; }
  });

  test("shared cap queues work and parallel completion reports mixed results once", async () => {
    await run({ tasks: ["a", "b", "fail-c", "d"].map(single) });
    await until(() => started("a") && started("b") && started("fail-c"), "first three");
    expect(started("d")).toBe(false);
    release("a");
    await until(() => started("d"), "queued child");
    for (const name of ["b", "fail-c", "d"]) release(name);
    await until(() => messages.length === 1, "parallel completion");
    expect(messages[0][0].content).toContain("3/4 succeeded");
    expect(messages[0][0].content).toContain("failed");
  });

  test("independent dispatches share the cap and shutdown cancels queued work", async () => {
    await run({ tasks: [single("x"), single("y")] });
    await run({ tasks: [single("z"), single("queued")] });
    await until(() => started("x") && started("y") && started("z"), "three children");
    expect(started("queued")).toBe(false);
    hooks.session_shutdown();
    await Bun.sleep(150);
    expect(started("queued")).toBe(false);
    expect(messages).toHaveLength(0);
  });

  test.skipIf(process.platform === "win32")("cancellation waits for detached descendant cleanup", async () => {
    const controller = new AbortController();
    let settled = false;
    const result = run({ ...single("detached"), background: false }, controller.signal).then((value: any) => { settled = true; return value; });
    const pidFile = path.join(dir, "detached.pid");
    await until(() => fs.existsSync(pidFile), "detached descendant start");
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    expect(alive()).toBe(true);
    try {
      controller.abort();
      await Bun.sleep(200);
      expect(settled).toBe(false);
      expect(alive()).toBe(true);
      await expect(result).rejects.toThrow("Subagent was aborted");
      await until(() => !alive(), "detached descendant exit");
      expect(alive()).toBe(false);
    } finally {
      if (alive()) { try { process.kill(pid, "SIGKILL"); } catch {} }
    }
  }, 15000);

  test("chain stops after a failed step", async () => {
    await run({ chain: [single("fail-first"), single("never")] });
    await until(() => started("fail-first"), "chain start");
    release("fail-first");
    await until(() => messages.length === 1, "chain completion");
    expect(messages[0][0].content).toContain("Chain stopped at step 1");
    expect(started("never")).toBe(false);
  });

  test("declined switch keeps work; shutdown and new session suppress old outcomes", async () => {
    await run(single("old"));
    await until(() => started("old"), "old child");
    ctx.ui.confirm = async () => false;
    expect(await hooks.session_before_switch({}, ctx)).toEqual({ cancel: true });
    expect(messages).toHaveLength(0);
    hooks.session_shutdown();
    hooks.session_start();
    release("old");
    await run(single("new"));
    await until(() => started("new"), "new child");
    release("new");
    await until(() => messages.length === 1, "new completion");
    await Bun.sleep(100);
    expect(messages).toHaveLength(1);
    expect(messages[0][0].content).toContain("output-new");
  });
});
