import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import extension from "../extensions/subagent/index";
import { Key, visibleWidth } from "@earendil-works/pi-tui";

const fixture = path.resolve(import.meta.dir, "fixtures/subagent-child.cjs");
const originalArg = process.argv[1];
const originalTelemetry = process.env.PI_SUBAGENT_TELEMETRY;
let dir: string;
let hooks: Record<string, Function>;
let events: EventEmitter;
let messages: any[];
let tool: any;
let ctx: any;
let commands: Record<string, any>;
let shortcuts: Record<string, any>;
let notifications: string[];
let component: any;
let finish: () => void;
const registerHook = (name: string, fn: Function) => {
  const previous = hooks[name];
  hooks[name] = previous ? (...args: any[]) => { previous(...args); return fn(...args); } : fn;
};

async function until(predicate: () => boolean, label: string, timeout = 4000) {
  const end = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${label}`);
    await Bun.sleep(10);
  }
}
const started = (name: string) => fs.existsSync(path.join(dir, `${name}.started`));
const release = (name: string) => fs.writeFileSync(path.join(dir, `${name}.release`), "");
let callNumber = 0;
const run = (params: any, signal = new AbortController().signal) => tool.execute(`call-${++callNumber}`, { agentScope: "project", ...params }, signal, undefined, ctx);
const single = (task: string) => ({ agent: "fixture", task });
async function steerWhenReady(id: string, message: string) {
  const end = Date.now() + 4000;
  while (true) {
    const result = await tool.execute("steer", { steer: id, message }, new AbortController().signal, undefined, ctx);
    if (!result.isError || result.content?.[0]?.text !== `Worker ${id} is still starting; try again when ready.`) return result;
    if (Date.now() >= end) throw new Error(`Timed out waiting to steer ${id}: ${result.content[0].text}`);
    await Bun.sleep(10);
  }
}
const fixtureAPI = () => ({ events, on: registerHook, registerCommand: (name: string, value: any) => { commands[name] = value; }, registerShortcut: (key: string, value: any) => { shortcuts[key] = value; }, registerTool: (t: any) => { tool = t; }, getSettings: () => ({}), sendMessage: (...args: any[]) => messages.push(args) });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dispatch-test-"));
  fs.mkdirSync(path.join(dir, ".pi/agents"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi/agents/fixture.md"), "---\nname: fixture\ndescription: test\n---\nfixture\n");
  process.argv[1] = fixture;
  process.env.PI_SUBAGENT_TELEMETRY = path.join(dir, "telemetry.jsonl");
  hooks = {}; commands = {}; shortcuts = {}; notifications = []; events = new EventEmitter(); messages = [];
  extension(fixtureAPI() as any);
  ctx = { cwd: dir, mode: "tui", hasUI: true, isIdle: () => true, ui: { notify: (message: string) => notifications.push(message), confirm: async () => true, custom: (factory: Function) => new Promise<void>(resolve => { finish = resolve; component = factory({ terminal: { rows: 20 }, requestRender() {} }, {}, {}, resolve); }) }, isProjectTrusted: () => true };
});

afterEach(async () => {
  hooks.session_shutdown();
  await Bun.sleep(100);
  process.argv[1] = originalArg;
  if (originalTelemetry === undefined) delete process.env.PI_SUBAGENT_TELEMETRY; else process.env.PI_SUBAGENT_TELEMETRY = originalTelemetry;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("controlled child dispatch", () => {
  test("ordinary workers inherit model and thinking but not stale delegation context", async () => {
    const original = process.env.PINKSHIFT_DELEGATION_CONTEXT;
    try {
      process.env.PINKSHIFT_DELEGATION_CONTEXT = "stale";
      ctx.model = { provider: "fixture", id: "large", api: "physical" };
      ctx.thinkingLevel = "high";
      await run(single("ordinary"));
      await until(() => started("ordinary"), "ordinary RPC child");
      const launch = JSON.parse(fs.readFileSync(path.join(dir, "ordinary.launch"), "utf8"));
      expect(launch.context).toBeUndefined();
      expect(launch.args[launch.args.indexOf("--model") + 1]).toBe("fixture/large");
      expect(launch.args[launch.args.indexOf("--thinking") + 1]).toBe("high");
      expect(process.env.PINKSHIFT_DELEGATION_CONTEXT).toBe("stale");
      release("ordinary");
      await until(() => messages.length === 1, "ordinary result");
    } finally {
      if (original === undefined) delete process.env.PINKSHIFT_DELEGATION_CONTEXT;
      else process.env.PINKSHIFT_DELEGATION_CONTEXT = original;
    }
  });

  test("background Auto forwards only child routing context and holds the lease past RPC settlement", async () => {
    const provider = "pinkshift-child-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const context = JSON.stringify({ launch: { provider }, providers: ["fixture"], budgetHandle: "shared" });
    const original = process.env.PINKSHIFT_DELEGATION_CONTEXT;
    ctx.model = { provider: "pinkshift-general", id: "general", api: "pi-virtual" };
    ctx.thinkingLevel = "high";
    let releases = 0;
    events.on("pinkshift:prepare-child", request => {
      expect(request.model).toBe(ctx.model);
      expect(request.cwd).toBe(dir);
      expect(request.selection).toEqual({ kind: "auto" });
      request.reply({ provider, context, extension: fixture, release: () => releases++ });
    });
    await run(single("pinkshift"));
    try {
      await until(() => started("pinkshift"), "delegated RPC child");
      const launch = JSON.parse(fs.readFileSync(path.join(dir, "pinkshift.launch"), "utf8"));
      expect(launch.context).toBe(context);
      expect(launch.args).toContain(fixture);
      expect(launch.args).toContain(`--${provider}`);
      expect(launch.args[launch.args.indexOf("--provider") + 1]).toBe(provider);
      expect(launch.args[launch.args.indexOf("--model") + 1]).toBe("auto");
      expect(launch.args).not.toContain("--thinking");
      expect(launch.args).not.toContain("pinkshift-general/general");
      expect(process.env.PINKSHIFT_DELEGATION_CONTEXT).toBe(original);
      release("pinkshift");
      await until(() => fs.existsSync(path.join(dir, "pinkshift.eof")), "RPC stdin close");
      expect(releases).toBe(0);
    } finally { fs.writeFileSync(path.join(dir, "pinkshift.exit"), ""); }
    await until(() => messages.length === 1, "background result");
    expect(releases).toBe(1);
    const telemetry = JSON.parse(fs.readFileSync(path.join(dir, "telemetry.jsonl"), "utf8"));
    expect(telemetry.model).toBe("fixture/small");
    expect(telemetry.thinkingLevel).toBe("off");
  });
  test("steering targets the exact running RPC worker and refuses Ask, queued and finished workers", async () => {
    const ack = await run({ tasks: ["barrier-a", "barrier-b", "barrier-c", "barrier-d"].map(single) });
    const ids = [...ack.content[0].text.matchAll(/fixture=([^\s]+) \((?:running|queued)\)/g)].map((m: RegExpMatchArray) => m[1]);
    expect(ids).toHaveLength(4);
    await until(() => started("barrier-a") && started("barrier-b") && started("barrier-c"), "barrier workers");
    const steer = (id: string, message: string) => tool.execute("steer", { steer: id, message }, new AbortController().signal, undefined, ctx);
    expect((await steer(ids[3], "queued" )).isError).toBe(true);
    expect((await steer("missing", "missing")).isError).toBe(true);
    events.emit("sassy:mode", { mode: "ask" });
    expect((await steer(ids[0], "blocked")).content[0].text).toContain("Ask");
    events.emit("sassy:mode", { mode: "work" });
    expect((await steerWhenReady(ids[0], "only-a")).content[0].text).toContain("queued");
    expect((await steerWhenReady(ids[1], "only-b")).content[0].text).toContain("queued");
    expect(JSON.parse(fs.readFileSync(path.join(dir, "barrier-a.steers"), "utf8"))).toEqual(["only-a"]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "barrier-b.steers"), "utf8"))).toEqual(["only-b"]);
    release("barrier-a");
    await until(() => started("barrier-d"), "queued worker starts after boundary");
    expect((await steer(ids[0], "too late")).isError).toBe(true);
    for (const name of ["barrier-b", "barrier-c", "barrier-d"]) release(name);
    await until(() => messages.length === 1, "steered completion");
    expect(messages[0][0].content).toContain("output-barrier-a only-a");
    expect(messages[0][0].content).toContain("output-barrier-b only-b");
    expect(fs.existsSync(path.join(dir, "barrier-c.steers"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "barrier-d.steers"))).toBe(false);
  });

  test("delayed prompt readiness refuses early steering and post-start failure is visible", async () => {
    const ack = await run(single("barrier-delayed"));
    const id = ack.content[0].text.match(/fixture=([^\s]+)/)[1];
    await until(() => started("barrier-delayed"), "delayed child starts");
    const steer = () => tool.execute("steer", { steer: id, message: "hello" }, new AbortController().signal, undefined, ctx);
    expect((await steer()).content[0].text).toContain("still starting");
    expect((await steerWhenReady(id, "hello")).content[0].text).toContain("queued");
    release("barrier-delayed");
    await until(() => messages.length === 1, "delayed completion");
    await run(single("post-start-failure"));
    await until(() => started("post-start-failure"), "failure starts");
    release("post-start-failure");
    await until(() => messages.length === 2, "failure completion");
    expect(messages[1][0].content).toContain("without a completed final assistant");
    expect(fs.readFileSync(path.join(dir, "telemetry.jsonl"), "utf8")).toContain("without a completed final assistant");
  });

  test("RPC tool barrier pauses idle watchdog and tool ceiling still fires", async () => {
    const idle = process.env.PI_SUBAGENT_IDLE_TIMEOUT_MS, ceiling = process.env.PI_SUBAGENT_TOOL_TIMEOUT_MS;
    process.env.PI_SUBAGENT_IDLE_TIMEOUT_MS = "250";
    process.env.PI_SUBAGENT_TOOL_TIMEOUT_MS = "900";
    try {
      const { default: timedExtension } = await import("../extensions/subagent/index?rpc-watchdog");
      timedExtension(fixtureAPI() as any);
      await run(single("barrier-watchdog"));
      await until(() => started("barrier-watchdog"), "watchdog barrier");
      await Bun.sleep(450);
      expect(messages).toHaveLength(0);
      await until(() => messages.length === 1, "tool ceiling", 12000);
      expect(messages[0][0].content).toContain("tool ran for 900ms");
    } finally {
      if (idle === undefined) delete process.env.PI_SUBAGENT_IDLE_TIMEOUT_MS; else process.env.PI_SUBAGENT_IDLE_TIMEOUT_MS = idle;
      if (ceiling === undefined) delete process.env.PI_SUBAGENT_TOOL_TIMEOUT_MS; else process.env.PI_SUBAGENT_TOOL_TIMEOUT_MS = ceiling;
    }
  }, 15000);

  test("child-reported model supersedes the resolved provider-qualified fallback", async () => {
    fs.writeFileSync(path.join(dir, ".pi/agents/fixture.md"), "---\nname: fixture\ndescription: test\nmodel: Provider/Mixed-Case-Suffix\n---\nfixture\n");
    await run(single("fallback-model"));
    await until(() => started("fallback-model"), "fallback model child");
    const fallback = commands.agents.handler("", ctx);
    component.render(100); component.handleInput("\r");
    expect(component.render(100)[0]).toContain("mixed-case-suffix");
    expect(component.render(100)[0]).not.toContain("Provider/");
    finish(); await fallback;
    release("fallback-model");
    await until(() => messages.length === 1, "fallback completion");
    await run(single("reported-model"));
    await until(() => started("reported-model"), "reported model child");
    const pending = commands.agents.handler("", ctx);
    component.render(100); component.handleInput("\x1b[B"); component.handleInput("\r");
    await until(() => component.render(100).join(" ").includes("child-model-suffix"), "child model in monitor");
    expect(component.render(100).join(" ")).not.toContain("mixed-case-suffix");
    finish(); await pending;
    release("reported-model");
    await until(() => messages.length === 2, "reported model completion");
  });

  test("environment concurrency override is applied at module load", async () => {
    const previous = process.env.PI_SUBAGENT_CONCURRENCY;
    process.env.PI_SUBAGENT_CONCURRENCY = "1";
    try {
      const { default: overriddenExtension } = await import("../extensions/subagent/index?concurrency-override");
      overriddenExtension(fixtureAPI() as any);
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
    hooks.session_start({}, { ...ctx, mode: "print" });
    approve(true);
    expect((await result).isError).toBe(true);
    expect(started("old-approval")).toBe(false);
  });

  test("shortcut transfers the same foreground worker and detaches caller abort", async () => {
    expect(shortcuts[Key.ctrlShift("b")]).toBeDefined();
    expect(shortcuts[Key.ctrl("b")]).toBeUndefined();
    const controller = new AbortController();
    const result = run({ ...single("transfer"), background: false }, controller.signal);
    await until(() => started("transfer"), "foreground child");
    await shortcuts[Key.ctrlShift("b")].handler(ctx);
    expect((await result).content[0].text).toContain("/agents");
    controller.abort();
    await commands.background.handler("", ctx);
    expect(notifications.at(-1)).toContain("No foreground");
    release("transfer");
    await until(() => messages.length === 1, "transferred outcome");
    expect(messages[0][0].content).toContain("output-transfer");
    await Bun.sleep(100);
    expect(messages).toHaveLength(1);
  });

  test("overlapping foreground calls can be targeted and fallback skips completed calls", async () => {
    const first = run({ ...single("overlap-a"), background: false });
    const second = run({ ...single("overlap-b"), background: false });
    await until(() => started("overlap-a") && started("overlap-b"), "overlapping children");
    const monitor = commands.agents.handler("", ctx);
    component.render(150); component.handleInput("\r"); component.handleInput("i");
    const jobId = component.render(150).join(" ").match(/Job ID: ([0-9a-f-]+)/)?.[1];
    expect(jobId).toBeDefined();
    finish(); await monitor;
    await commands.background.handler(jobId, ctx);
    expect((await first).content[0].text).toContain("overlap-a");
    await commands.background.handler("", ctx);
    expect((await second).content[0].text).toContain("overlap-b");
    release("overlap-a"); release("overlap-b");
    await until(() => messages.length === 2, "overlap outcomes");
  });

  test("foreground render resizes, styles metadata and clears on handoff", async () => {
    ctx.model = { provider: "example", id: "GPT-6.3-ASTRA" };
    const args = { ...single("reported-model"), background: false, agentScope: "project" };
    const styles: string[] = [];
    const theme = { fg: (style: string, text: string) => { styles.push(style); return text; }, bold: (text: string) => text };
    let invalidations = 0;
    let partial: any;
    let composed = "";
    const compose = () => {
      composed = tool.renderCall(args, theme, renderContext).render(90).join(" ");
      if (partial) composed += tool.renderResult(partial, { expanded: true }, theme, renderContext).render(90).join(" ");
    };
    const renderContext = { toolCallId: "render-call", invalidate: () => { invalidations++; compose(); } };
    compose();
    const result = tool.execute("render-call", args, new AbortController().signal, (update: any) => { partial = update; compose(); }, ctx);
    await until(() => started("reported-model"), "render child");
    await until(() => partial !== undefined, "partial output");
    expect(composed).toContain("reported-model");
    for (const expanded of [false, true]) {
      const output = tool.renderResult(partial, { expanded }, theme, renderContext).render(90).join(" ");
      expect(output).toContain("⏳");
      expect(output).not.toContain("✓");
    }
    const view = tool.renderCall(args, theme, renderContext);
    const wide = view.render(90);
    expect(wide[0]).toContain("subagent fixture [project]");
    expect(wide.join(" ")).toContain("reported-model");
    expect(wide[0].endsWith("[Ctrl+B] Send to background")).toBe(true);
    expect(view.render(35).length).toBeGreaterThanOrEqual(3);
    expect(view.render(35)[1].endsWith("[Ctrl+B] Send to background")).toBe(true);
    expect(view.render(1).every((line: string) => visibleWidth(line) <= 1)).toBe(true);
    expect(styles).toContain("accent");
    expect(invalidations).toBeGreaterThan(0);
    await shortcuts[Key.ctrlShift("b")].handler(ctx);
    const acknowledgement = await result;
    expect(composed).not.toContain("[Ctrl+B]");
    expect(tool.renderResult(acknowledgement, { expanded: true }, theme, renderContext).render(90).join(" ")).toContain("started");
    release("reported-model");
    await until(() => messages.length === 1, "render outcome");
  });

  test.each(["chain", "parallel"]) ("%s foreground rendering retires on ordinary completion and replay", async (mode) => {
    const names = ["reported-model", `${mode}-b`];
    const args = { [mode === "chain" ? "chain" : "tasks"]: names.map(single), background: false, agentScope: "project" };
    const theme = { fg: (_style: string, text: string) => text, bold: (text: string) => text };
    let invalidations = 0, partial: any;
    const context = { toolCallId: `render-${mode}`, invalidate: () => { invalidations++; } };
    const call = () => tool.renderCall(args, theme, context).render(100).join(" ");
    expect(call()).not.toContain("[Ctrl+B]");
    const result = tool.execute(context.toolCallId, args, new AbortController().signal, (update: any) => { partial = update; }, ctx);
    await until(() => started(names[0]) && partial, `${mode} starts`);
    expect(call()).toContain("[Ctrl+B] Send to background");
    expect(call()).toContain(`${mode} (2 ${mode === "chain" ? "steps" : "tasks"})`);
    for (const expanded of [false, true]) {
      const output = tool.renderResult(partial, { expanded }, theme, context).render(100).join(" ");
      expect(output).toContain("⏳");
      expect(output).not.toContain("✓");
    }
    release(names[0]);
    await until(() => started(names[1]), `${mode} second child`);
    if (mode === "parallel") {
      await until(() => partial.details.results.some((r: any) => r.exitCode === 0) && partial.details.results.some((r: any) => r.exitCode === -1), `${mode} mixed partial`);
      expect(tool.renderResult(partial, { expanded: false }, theme, context).render(100).join(" ")).toContain("⏳");
    }
    release(names[1]);
    const completed = await result;
    expect(invalidations).toBeGreaterThanOrEqual(2);
    expect(call()).not.toContain("[Ctrl+B]");
    for (const expanded of [false, true]) {
      const output = tool.renderResult(completed, { expanded }, theme, context).render(100).join(" ");
      expect(output).toContain("✓");
      expect(output).not.toContain("⏳");
    }
    expect(call()).not.toContain("[Ctrl+B]");
    expect(messages).toHaveLength(0);
  });

  test("completion and transfer boundary delivers exactly one outcome", async () => {
    const result = run({ ...single("boundary"), background: false });
    await until(() => started("boundary"), "boundary child");
    release("boundary");
    await commands.background.handler("", ctx);
    const text = (await result).content[0].text;
    if (text.includes("started")) {
      await until(() => messages.length === 1, "boundary outcome");
      expect(messages[0][0].content).toContain("output-boundary");
    } else {
      expect(text).toBe("output-boundary");
      expect(messages).toHaveLength(0);
    }
    await Bun.sleep(100);
    expect(messages.length).toBe(text.includes("started") ? 1 : 0);
  });

  test("command fallback transfers foreground work", async () => {
    const result = run({ ...single("fallback"), background: false });
    await until(() => started("fallback"), "fallback child");
    await commands.background.handler("", ctx);
    expect((await result).content[0].text).toContain("started");
    release("fallback");
    await until(() => messages.length === 1, "fallback outcome");
    expect(messages[0][0].content).toContain("output-fallback");
  });

  test("completed foreground work stays inline and cannot be transferred afterward", async () => {
    const result = run({ ...single("inline"), background: false });
    await until(() => started("inline"), "inline child");
    release("inline");
    expect((await result).content[0].text).toBe("output-inline");
    await commands.background.handler("", ctx);
    expect(notifications.at(-1)).toContain("No foreground");
    expect(messages).toHaveLength(0);
  });

  test("caller abort before transfer prevents handoff", async () => {
    const controller = new AbortController();
    const result = run({ ...single("abort-before"), background: false }, controller.signal);
    await until(() => started("abort-before"), "abort child");
    controller.abort();
    await commands.background.handler("", ctx);
    expect(notifications.at(-1)).toContain("No foreground");
    expect((await result).isError).toBe(true);
    expect(messages).toHaveLength(0);
  }, 15000);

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
    const valid = run({ agent: "profiled", task: "profile-ok", profile: "known", background: false });
    await until(() => started("profile-ok"), "profiled RPC child");
    release("profile-ok");
    const completed = await valid;
    expect(completed.details.results[0].model).toBe("example/model");
    expect(completed.details.results[0].profile).toBe("known");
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

  test("monitor cancels one running and one queued same-role child without stopping siblings", async () => {
    await run({ tasks: ["cancel-running", "keep-a", "keep-b", "cancel-queued"].map(single) });
    await until(() => started("cancel-running") && started("keep-a") && started("keep-b"), "running children");
    const pending = commands.agents.handler("", ctx);
    const screen = () => component.render(160).join("\n");
    expect(screen()).toContain("queued fixture");
    component.handleInput("\x1b[B"); component.handleInput("\x1b[B"); component.handleInput("\x1b[B");
    component.handleInput("x"); component.handleInput("y");
    component.handleInput("\x1b[A"); component.handleInput("\x1b[A"); component.handleInput("\x1b[A");
    component.handleInput("x"); component.handleInput("y");
    for (const name of ["keep-a", "keep-b"]) release(name);
    await until(() => messages.length === 1, "targeted cancellation completion", 10000);
    expect(started("cancel-queued")).toBe(false);
    expect(messages[0][0].content).toContain("output-keep-a");
    expect(messages[0][0].content).toContain("output-keep-b");
    expect(messages[0][0].content.match(/\] cancelled/g)).toHaveLength(2);
    expect(screen()).toContain("completed fixture");
    expect(screen()).toContain("cancelled fixture");
    expect(screen()).toContain("↑15 ↓5");
    finish(); await pending;
  }, 15000);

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
      const cancelled = await result;
      expect(cancelled.isError).toBe(true);
      expect(cancelled.details.results[0].status).toBe("cancelled");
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
    hooks.session_start({}, { ...ctx, mode: "print" });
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
