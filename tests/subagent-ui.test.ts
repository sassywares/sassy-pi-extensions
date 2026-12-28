import { test, expect } from "bun:test";
import { installAgentUI } from "../extensions/subagent/agent-ui.js";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { AgentRow } from "../extensions/subagent/history.js";

test("monitor, editor navigation, history and targeted cancellation", async () => {
  const handlers: Record<string, Function> = {};
  let command: any, factory: any, widget: any, component: any, finish: any;
  let forwarded = 0, text = "", focused = true, autocomplete = false;
  const inputs: string[] = [];
  const base = () => ({ getText: () => text, focused, get capturesViewportInput() { return autocomplete; }, handleInput(data: string) { forwarded++; inputs.push(data); } });
  factory = base;
  const rows: AgentRow[] = ["old", "a", "b"].map(id => ({ id, role: "worker", task: id, activity: "working", status: id === "old" ? "completed" : "running", input: 1200, output: 5, startedAt: Date.now(), lines: ["task", `response-${id}`] }));
  const cancelled: string[] = [];
  const pi = { on(name: string, cb: Function) { handlers[name] = cb; }, registerCommand(_name: string, value: any) { command = value; } };
  const tui = { terminal: { rows: 10 }, requestRender() {} };
  const ui = { getEditorComponent: () => factory, setEditorComponent: (f: any) => { factory = f; }, setWidget: (_key: string, value: any) => { widget = value; }, custom: (f: Function) => new Promise(resolve => { finish = resolve; component = f(tui, {}, {}, resolve); }) };
  const ctx = { mode: "tui", ui };
  installAgentUI(pi as any, () => rows, id => cancelled.push(id));
  handlers.session_start({}, ctx);
  expect(widget(tui).render(80).join(" ")).toContain("↑1.2k ↓5");
  const editor = factory(tui, {}, {});
  editor.handleInput("\x02"); editor.handleInput("a"); expect(inputs).toEqual(["\x02", "a"]); forwarded = 0;
  text = "draft"; editor.handleInput("\x1b[B"); expect(forwarded).toBe(1);
  text = ""; autocomplete = true; editor.handleInput("\x1b[B"); expect(forwarded).toBe(2);
  autocomplete = false; editor.handleInput("\x1b[B");
  expect(component).toBeUndefined();
  expect(widget(tui).render(80).join(" ")).toContain("❯");
  editor.handleInput("\x1b[B"); editor.handleInput("x");
  expect(widget(tui).render(80).join(" ")).toContain("y confirm");
  expect(widget(tui).render(12).join(" ")).toContain("y confirm");
  editor.handleInput("\x02"); expect(inputs.at(-1)).toBe("\x02");
  editor.handleInput("\x1b[B"); editor.handleInput("\x1b[B"); editor.handleInput("x");
  editor.handleInput("y");
  expect(cancelled).toEqual(["b"]);
  editor.handleInput("\r"); expect(component.render(80).join(" ")).toContain("worker · running");
  expect(widget).toBeUndefined();
  expect(component.render(80).join(" ")).toContain("response-b");
  rows[2].status = "completed"; expect(component.render(80).join(" ")).toContain("completed");
  rows[2].lines = Array.from({ length: 12 }, (_, i) => `line-${i}`);
  component.handleInput("\x1b[A"); component.handleInput("\x1b[A");
  expect(component.render(80).join(" ")).toContain("line-7");
  component.handleInput("\x1b");
  expect(text).toBe(""); expect(editor.focused).toBe(true);
  await Promise.resolve();
  expect(widget).toBeDefined();
  const history = command.handler("", ctx); component.render(80);
  component.handleInput("\x1b[B"); component.handleInput("\x1b[B"); component.handleInput("\r");
  expect(component.render(80).join(" ")).toContain("line-7");
  component.handleInput("\x1b"); component.handleInput("\x1b"); await history;
  rows[1].status = "completed";
  const pending = command.handler("", ctx); expect(component.render(80).join(" ")).toContain("worker #old"); finish(); await pending;
  handlers.session_shutdown({}, ctx);
  expect(factory).toBe(base);
});


test("inline selection and confirmation never retarget on completion", async () => {
  const handlers: Record<string, Function> = {};
  const forwarded: string[] = [];
  let factory: any = () => ({ getText: () => "", handleInput(data: string) { forwarded.push(data); } }), widget: any, component: any;
  const rows: AgentRow[] = ["a", "b"].map(id => ({ id, role: "worker", task: id, activity: "", status: "running", input: 0, output: 0, startedAt: Date.now(), lines: [id] }));
  const cancelled: string[] = [];
  const tui = { terminal: { rows: 10 }, requestRender() {} };
  const ui = { getEditorComponent: () => factory, setEditorComponent: (f: any) => { factory = f; }, setWidget: (_k: string, v: any) => { widget = v; }, custom: (f: Function) => new Promise(resolve => { component = f(tui, {}, {}, resolve); }) };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand() {} } as any, () => rows, id => cancelled.push(id));
  handlers.session_start({}, ctx);
  const editor = factory(tui, {}, {});
  editor.handleInput("\x1b[B"); editor.handleInput("x");
  rows[0].status = "completed";
  await Bun.sleep(550);
  expect(widget(tui).render(80).join(" ")).not.toContain("y confirm");
  editor.handleInput("\x1b[B"); editor.handleInput("x"); editor.handleInput("y");
  expect(cancelled).toEqual(["b"]);
  editor.handleInput("\r");
  expect(component.render(80).join(" ")).toContain("worker · running");
  expect(widget).toBeUndefined();
  component.handleInput("\x1b"); await Promise.resolve();
  rows[0].status = "running";
  editor.handleInput("\x1b[B"); editor.handleInput("x");
  rows[0].status = "completed";
  editor.handleInput("y");
  expect(cancelled).toEqual(["b"]);
  expect(forwarded).toEqual(["y"]);
  editor.handleInput("\x1b[B");
  rows[1].status = "completed";
  await Bun.sleep(550);
  editor.handleInput("\r");
  expect(forwarded.at(-1)).toBe("\r");
  handlers.session_shutdown({}, ctx);
});

test("idle monitor leaves native spacing untouched and clears only installed widgets", async () => {
  const handlers: Record<string, Function> = {};
  const calls: any[] = [];
  let factory: any;
  const row: AgentRow = { id: "a", role: "worker", task: "task", activity: "", status: "completed", input: 0, output: 0, startedAt: Date.now(), lines: [] };
  const ui = { getEditorComponent: () => factory, setEditorComponent: (f: any) => { factory = f; }, setWidget: (_key: string, value: any) => calls.push(value) };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand() {} } as any, () => [row], () => {});
  handlers.session_start({}, ctx);
  try {
    expect(calls).toEqual([]);
    await Bun.sleep(550);
    expect(calls).toEqual([]);
    row.status = "running";
    await Bun.sleep(550);
    expect(typeof calls.at(-1)).toBe("function");
    row.status = "completed";
    await Bun.sleep(550);
    expect(calls.at(-1)).toBeUndefined();
    const count = calls.length;
    await Bun.sleep(550);
    expect(calls.length).toBe(count);
    handlers.session_shutdown({}, ctx);
    expect(calls.length).toBe(count);
    row.status = "running";
    handlers.session_start({}, ctx);
    expect(typeof calls.at(-1)).toBe("function");
    handlers.session_shutdown({}, ctx);
    expect(calls.at(-1)).toBeUndefined();
    expect(calls.length).toBe(count + 2);
  } finally {
    handlers.session_shutdown({}, ctx);
  }
});

test("fallback editor embeds Pi's working status while preserving custom editors", () => {
  const handlers: Record<string, Function> = {};
  let factory: any;
  const ui = { getEditorComponent: () => factory, setEditorComponent: (f: any) => { factory = f; }, setWidget() {} };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand() {} } as any, () => [], () => {});
  handlers.session_start({}, ctx);
  const fallback = factory({}, {}, {});
  expect(fallback.embedWorkingStatus).toBe(true);
  handlers.session_shutdown({}, ctx);
  expect(factory).toBeUndefined();

  const custom = { getText: () => "draft", handleInput() {}, embedWorkingStatus: false };
  const prior = () => custom;
  factory = prior;
  handlers.session_start({}, ctx);
  expect(factory({}, {}, {})).toBe(custom);
  expect(custom.embedWorkingStatus).toBe(false);
  handlers.session_shutdown({}, ctx);
  expect(factory).toBe(prior);
});

test("widget follows the installed editor's live horizontal padding at both edges", () => {
  const handlers: Record<string, Function> = {};
  let padding = 2, factory: any = () => ({ getText: () => "draft", getPaddingX: () => padding, handleInput() {} }), widget: any;
  const row: AgentRow = { id: "12345678", role: "worker", task: "a long task for a narrow window", activity: "working", status: "running", input: 1200, output: 5, startedAt: Date.now(), lines: [] };
  const ui = { getEditorComponent: () => factory, setEditorComponent: (f: any) => { factory = f; }, setWidget: (_key: string, value: any) => { widget = value; } };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand() {} } as any, () => [row], () => {});
  handlers.session_start({}, ctx);
  const editor = factory({}, {}, {});
  const component = widget({ requestRender() {} });
  for (const [width, configured] of [[40, 2], [40, 5], [5, 5], [1, 5], [40, 0]]) {
    padding = configured;
    const inset = Math.min(configured, Math.floor((width - 1) / 2));
    for (const line of component.render(width)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      expect(line.startsWith(" ".repeat(inset))).toBe(true);
      expect(line.endsWith(" ".repeat(inset))).toBe(true);
      expect(visibleWidth(line.slice(inset, inset ? -inset : undefined))).toBeLessThanOrEqual(width - 2 * inset);
    }
  }
  expect(editor.getText()).toBe("draft");
  handlers.session_shutdown({}, ctx);
});

test("compact widget aligns usage, styles states, sanitizes excerpts and follows output padding", async () => {
  const handlers: Record<string, Function> = {};
  let widget: any, factory: any = () => ({ getText: () => "", getPaddingX: () => 4, handleInput() {} });
  let outputPad: number | undefined = 0;
  const now = Date.now();
  const rows: AgentRow[] = [
    { id: "secret-id", dispatchId: "secret-job", role: "worker", model: "GPT-6.3-ASTRA-preview\x1b[31m", task: "first\x1b[31m task界", activity: "secret-tool", status: "running", input: 12400, output: 2100, startedAt: now - 84000, lines: [] },
    { id: "other-id", role: "scout", task: "second task", activity: "hidden", status: "queued", input: 0, output: 0, lines: [] },
  ];
  const ui = { getEditorComponent: () => factory, setEditorComponent: (f: any) => { factory = f; }, setWidget: (_key: string, value: any) => { widget = value; } };
  const pi = { on(n: string, f: Function) { handlers[n] = f; }, registerCommand() {}, getSettings: () => ({ outputPad }) };
  const theme = { fg: (name: string, text: string) => `\x1b[${name === "accent" ? 31 : name === "muted" ? 32 : 90}m${text}\x1b[0m` };
  installAgentUI(pi as any, () => rows, () => {});
  handlers.session_start({}, { mode: "tui", ui });
  try {
    factory({}, {}, {});
    const tui = { requestRender() {} };
    const render = (width: number) => widget(tui, theme).render(width) as string[];
    const lines = render(90);
    expect(lines[0]).toContain("Sub-agents • 1 running · 1 queued");
    expect(lines[0]).toContain("↓ inspect · /agents");
    expect(lines[1]).toMatch(/\x1b\[31m[◜◝◞◟]\x1b\[0m/);
    expect(lines[2]).toContain("\x1b[32m○\x1b[0m");
    expect(lines[1]).toContain("\x1b[90mfirst");
    rows[0].task = "界界 a long task that must be clipped in the compact widget";
    const clipped = render(42)[1];
    let foreground = "", text = "";
    const colors: string[] = [];
    for (const part of clipped.match(/\x1b\[[0-9;]*m|[^\x1b]+/g) ?? []) {
      if (part.startsWith("\x1b[")) foreground = part.slice(2, -1) === "0" ? "" : part.slice(2, -1);
      else { text += part; colors.push(...Array.from(part, () => foreground)); }
    }
    const excerptStart = Array.from(text.slice(0, text.indexOf("界"))).length;
    const dotsEnd = Array.from(text.slice(0, text.indexOf("...") + 3)).length;
    expect(text).toContain("界界");
    expect(text).toContain("...");
    expect(colors.slice(excerptStart, dotsEnd)).toEqual(Array(dotsEnd - excerptStart).fill("90"));
    for (const width of [20, 25, 30, 35, 40]) expect(render(width).every(line => visibleWidth(line) <= width)).toBe(true);
    rows[0].task = "first\x1b[31m task界";
    expect(lines.join(" ")).not.toContain("secret-");
    expect(lines[1]).not.toContain("\x1b[31m task");
    const plain = lines.map(line => line.replace(/\x1b\[[0-9;]*m/g, ""));
    const rightEdge = (line: string, field: string) => {
      const start = line.indexOf(field);
      expect(start).toBeGreaterThanOrEqual(0);
      return visibleWidth(line.slice(0, start)) + visibleWidth(field);
    };
    expect(plain[1]).toContain("gpt-6.3-astra-preview");
    expect(plain[2]).not.toContain("astra");
    expect(render(35).join(" ")).not.toContain("astra");
    expect(plain[2]).not.toMatch(/[↑↓]|\d+s/);
    expect(render(90)[2]).toBe(lines[2]);
    rows[1].status = "running";
    rows[1].startedAt = Date.now() - 4000;
    const started = render(90).map(line => line.replace(/\x1b\[[0-9;]*m/g, ""));
    expect(rightEdge(started[1], "↑12.4k")).toBe(rightEdge(started[2], "↑0"));
    expect(started[2]).toContain("4s");
    rows[1].endedAt = rows[1].startedAt + 5000;
    expect(render(90)[2]).toContain("5s");
    rows[1].status = "queued";
    expect(plain[1]).toMatch(/1m \d{2}s/);
    expect(render(0)).toEqual(["", "", ""]);
    for (const width of [0, 1, 8, 20, 35, 90]) expect(render(width).every(line => visibleWidth(line) <= width)).toBe(true);
    expect(render(20).join(" ")).not.toContain("first");
    outputPad = 1;
    expect(render(90)[0].startsWith(" Sub-agents")).toBe(true);
    outputPad = undefined;
    expect(render(90)[0].startsWith(" Sub-agents")).toBe(true);
    await Bun.sleep(550);
    expect(render(90)[1]).toMatch(/\x1b\[31m[◜◝◞◟]\x1b\[0m/);
    rows[1].status = "completed";
    await Bun.sleep(550);
    expect(render(90)[0]).not.toContain("queued");
  } finally { handlers.session_shutdown(); }
});

test("activity animation repaints visible widget and running tool conversation only", async () => {
  const originalSetInterval = globalThis.setInterval, originalClearInterval = globalThis.clearInterval;
  const intervals = new Map<number, () => void>();
  let nextId = 0;
  globalThis.setInterval = ((callback: () => void, delay: number) => { const id = ++nextId; intervals.set(id, callback); delays.set(id, delay); return id; }) as typeof setInterval;
  globalThis.clearInterval = ((id: number) => { intervals.delete(id); }) as typeof clearInterval;
  const delays = new Map<number, number>();
  const handlers: Record<string, Function> = {};
  let command: any, widget: any, component: any, requests = 0;
  const row = { id: "a", role: "worker", task: "task", activity: "", status: "running", input: 0, output: 0, startedAt: Date.now(), lines: [], entries: [{ kind: "tool", id: "tool", name: "read", summary: "file", state: "running" }] } as AgentRow;
  const tui = { terminal: { rows: 20 }, requestRender() { requests++; } };
  const ui = { getEditorComponent: () => undefined, setEditorComponent() {}, setWidget(_key: string, value: any) { widget = value; }, custom: (f: Function) => new Promise(resolve => { component = f(tui, {}, {}, resolve); }) };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand(_n: string, c: any) { command = c; } } as any, () => [row], () => {});
  try {
    handlers.session_start({}, ctx);
    const tick = () => { for (const [id, callback] of intervals) if (delays.get(id) === 100) callback(); };
    const arc = (lines: string[]) => lines.join(" ").match(/[◜◝◞◟]/)?.[0];
    const widgetComponent = widget(tui, {});
    const before = arc(widgetComponent.render(80));
    expect(before).toBeDefined();
    tick(); expect(requests).toBe(1);
    expect(arc(widgetComponent.render(80))).not.toBe(before);
    const pending = command.handler("", ctx);
    component.render(80); component.handleInput("\r");
    const conversation = component.render(80);
    expect(conversation.join(" ")).toContain("read · file · running");
    const selectedArc = arc(conversation);
    expect(selectedArc).toBeDefined();
    const count = requests; tick(); expect(requests).toBe(count + 1);
    expect(arc(component.render(80))).not.toBe(selectedArc);
    row.status = "completed"; component.render(80);
    const idle = requests; tick(); expect(requests).toBe(idle);
    row.status = "running"; component.render(80);
    component.handleInput("\x1b"); component.handleInput("\x1b"); await pending;
    const gone = requests; tick(); expect(requests).toBe(gone);
    handlers.session_shutdown({}, ctx);
    const stopped = requests; tick(); expect(requests).toBe(stopped);
    expect(intervals.size).toBe(0);
  } finally {
    handlers.session_shutdown({}, ctx);
    globalThis.setInterval = originalSetInterval; globalThis.clearInterval = originalClearInterval;
  }
});

test("steering keeps worker drafts and failures isolated and queues only the selected worker", async () => {
  const handlers: Record<string, Function> = {};
  let command: any, component: any;
  const rows: AgentRow[] = ["a", "b"].map(id => ({ id, role: "worker", task: id, activity: "", status: "running", steerReady: true, input: 0, output: 0, startedAt: Date.now(), lines: Array.from({ length: 12 }, (_, i) => `${id}-line-${i}`) }));
  const calls: string[][] = [];
  let blocked = true;
  const tui = { terminal: { rows: 8 }, requestRender() {} };
  const ui = { getEditorComponent: () => undefined, setEditorComponent() {}, setWidget() {}, custom: (f: Function) => new Promise(resolve => { component = f(tui, {}, {}, resolve); }) };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand(_n: string, c: any) { command = c; } } as any, () => rows, () => {}, async (id, message) => { calls.push([id, message]); if (blocked) throw new Error("Ask blocked"); return `Worker ${id}: steering queued; it has not necessarily been acted upon.`; });
  handlers.session_start({}, ctx);
  let view = command.handler("", ctx);
  component.render(80); component.handleInput("\r"); component.render(80);
  component.handleInput("\x1b[A"); component.handleInput("\x1b[A");
  const before = component.render(80).join(" ");
  component.handleInput("s"); expect(component.render(80).join(" ")).toContain("Steer worker");
  component.handleInput("hello"); component.handleInput("\x1b[D"); component.handleInput("!"); component.handleInput("\r");
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(calls).toEqual([["a", "hell!o"]]);
  expect(component.render(80).join(" ")).toContain("Could not queue: Ask blocked");
  component.handleInput("\x1b"); await view;
  view = command.handler("", ctx); component.render(80); component.handleInput("\x1b[B"); component.handleInput("\r"); component.handleInput("s");
  expect(component.render(80).join(" ")).toContain("Steer worker");
  component.handleInput("other"); component.handleInput("\x1b"); await view;
  view = command.handler("", ctx); component.render(80); component.handleInput("\r");
  expect(component.render(80).join(" ")).toContain("a-line-6");
  expect(before).toContain("a-line-6");
  component.handleInput("s"); blocked = false; component.handleInput("\r");
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(calls[1]).toEqual(["a", "hell!o"]);
  expect(component.render(100).join(" ")).toContain("Steering queued · after current tool calls");
  component.handleInput("i");
  expect(component.render(100).join(" ")).toContain("Steering queued · after current tool calls");
  rows[0].userMessages = 1;
  expect(component.render(100).join(" ")).not.toContain("Steering queued");
  component.handleInput("s"); component.handleInput("again"); component.handleInput("\r");
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(component.render(100).join(" ")).toContain("Steering queued");
  rows[0].status = "completed";
  expect(component.render(100).join(" ")).not.toContain("Steering queued");
  expect(component.render(100).join(" ")).toContain("a-line-6");
  component.handleInput("\x1b"); component.handleInput("\x1b"); await view;
  handlers.session_shutdown({}, ctx);
});

test("wraps visual lines, remembers scroll after reopening, and accepts optional editor focus", async () => {
  const handlers: Record<string, Function> = {};
  let command: any, factory: any = () => ({ getText: () => "", handleInput() {} }), component: any;
  const row: AgentRow = { id: "12345678", role: "worker", task: "t", activity: "a very long activity", status: "running", input: 1234, output: 5, startedAt: Date.now(), lines: ["abcdefghijklmnopqrstuvwxyz0123456789"] };
  const tui = { terminal: { rows: 6 }, requestRender() {} };
  const ui = { getEditorComponent: () => factory, setEditorComponent: (f: any) => { factory = f; }, setWidget() {}, custom: (f: Function) => new Promise(resolve => { component = f(tui, {}, {}, resolve); }) };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand(_n: string, c: any) { command = c; } } as any, () => [row], () => {});
  handlers.session_start({}, ctx);
  const editor = factory(tui, {}, {});
  editor.handleInput("\x1b[B");
  expect(component).toBeUndefined();
  editor.handleInput("\r");
  expect(component).toBeDefined();
  expect(component.render(10).join("")).toContain("uvwxyz0123456789");
  component.handleInput("\x1b[A"); component.handleInput("\x1b[A");
  expect(component.render(10).join("")).toContain("abcdefghij");
  component.handleInput("\x1b"); await Promise.resolve();
  const pending = command.handler("", ctx); component.render(10); component.handleInput("\r");
  expect(component.render(10).join("")).toContain("abcdefghij");
  component.handleInput("\x1b"); component.handleInput("\x1b"); await pending;
  handlers.session_shutdown({}, ctx);
});

test("inspection separates header and footer while keeping short views navigable", async () => {
  const handlers: Record<string, Function> = {};
  let command: any, component: any;
  const row: AgentRow = { id: "id", role: "worker", task: "the task", activity: "", status: "running", input: 0, output: 0, lines: [], entries: [{ kind: "tool", id: "tool", name: "read", state: "running" }] };
  const tui = { terminal: { rows: 20 }, requestRender() {} };
  const ui = { getEditorComponent: () => undefined, setEditorComponent() {}, setWidget() {}, custom: (f: Function) => new Promise(resolve => { component = f(tui, {}, {}, resolve); }) };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand(_n: string, c: any) { command = c; } } as any, () => [row], () => {});
  handlers.session_start({}, ctx);
  const pending = command.handler("", ctx);
  component.render(40); component.handleInput("\r");
  const lines: string[] = component.render(40);
  expect(lines[1]).toContain("─"); expect(lines[2].trim()).toBe("");
  expect(lines[3]).toContain("Task"); expect(lines[4].trim()).toBe("");
  expect(lines[5]).toContain("the task");
  const footer = lines.findIndex(line => line.includes("Esc main"));
  expect(lines[footer - 1]).toContain("─"); expect(lines[footer + 1]).toContain("─"); expect(lines[footer + 2].trim()).toBe("");
  tui.terminal.rows = 6;
  expect(component.render(40).length).toBeLessThanOrEqual(6);
  component.handleInput("\x1b[A");
  expect(component.render(40).join(" ")).toContain("Task");
  component.handleInput("\t"); expect(component.render(40).join(" ")).toContain("read");
  component.handleInput("x"); expect(component.render(40).join(" ")).toContain("confirm");
  component.handleInput("n"); component.handleInput("\x1b"); component.handleInput("\x1b"); await pending;
  handlers.session_shutdown({}, ctx);
});

test("structured conversations hide IDs, expand tools, and show errors", async () => {
  const handlers: Record<string, Function> = {};
  let command: any, component: any;
  const row = { id: "private-worker", dispatchId: "private-job", role: "worker", task: "task", activity: "", status: "running", input: 0, output: 0, startedAt: Date.now(), lines: [], entries: [
    { kind: "tool", id: "one", name: "read", summary: "file", output: "hidden result", state: "success" },
    { kind: "tool", id: "two", name: "bash", summary: "failed", output: "visible failure", state: "error" },
  ] } as AgentRow;
  const tui = { terminal: { rows: 20 }, requestRender() {} };
  const ui = { getEditorComponent: () => undefined, setEditorComponent() {}, setWidget() {}, custom: (f: Function) => new Promise(resolve => { component = f(tui, {}, {}, resolve); }) };
  const ctx = { mode: "tui", ui };
  installAgentUI({ on(n: string, f: Function) { handlers[n] = f; }, registerCommand(_n: string, c: any) { command = c; } } as any, () => [row], () => {});
  handlers.session_start({}, ctx);
  const pending = command.handler("", ctx);
  component.render(80); component.handleInput("\r");
  row.model = "Mixed-Case-Suffix\x1b[31m";
  const wide = component.render(80)[0];
  expect(wide).toContain("tool failed");
  expect(wide).toContain("mixed-case-suffix [31m");
  expect(wide.endsWith("↑0 ↓0")).toBe(true);
  expect(wide).not.toContain("\x1b");
  const narrow = component.render(40)[0];
  expect(narrow).toContain("tool failed");
  expect(narrow).not.toContain("mixed-case");
  expect(visibleWidth(narrow)).toBeLessThanOrEqual(40);
  row.model = undefined;
  expect(component.render(80)[0]).not.toContain("mixed-case");
  let text = component.render(80).join(" ");
  expect(text).not.toContain("private-worker"); expect(text).toContain("hidden result"); expect(text).toContain("visible failure");
  component.handleInput("\r"); expect(component.render(80).join(" ")).toContain("hidden result");
  component.handleInput("i"); expect(component.render(80).join(" ")).toContain("private-worker");
  component.handleInput("\x1b"); component.handleInput("\x1b"); await pending;
  handlers.session_shutdown({}, ctx);
});


test("inspection shares live output and editor padding across views", async () => {
  const handlers: Record<string, Function> = {};
  let command: any, component: any, outputPad: number | undefined = 1, settings = true, editorPadding = 2;
  let factory: any = () => ({ getText: () => "", getPaddingX: () => editorPadding, handleInput() {} });
  const row: AgentRow = { id: "id", role: "worker", task: "abcdefghijklmno", activity: "", status: "running", steerReady: true, input: 0, output: 0, startedAt: Date.now(), lines: ["abcdefghijklmnopqrstuvwxyz"] };
  const tui = { terminal: { rows: 20 }, requestRender() {} };
  const ui = { getEditorComponent: () => factory, setEditorComponent: (f: any) => { factory = f; }, setWidget() {}, custom: (f: Function) => new Promise(resolve => { component = f(tui, {}, {}, resolve); }) };
  const ctx = { mode: "tui", ui };
  const pi = { on(n: string, f: Function) { handlers[n] = f; }, registerCommand(_n: string, c: any) { command = c; }, getSettings: () => settings ? { outputPad } : undefined };
  installAgentUI(pi as any, () => [row], () => {}, async () => "accepted");
  handlers.session_start({}, ctx);
  factory(tui, {}, {});
  const pending = command.handler("", ctx);
  const check = (width: number, inset: number) => {
    const lines: string[] = component.render(width);
    for (const line of lines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      expect(line.startsWith(" ".repeat(inset))).toBe(true);
      expect(line.endsWith(" ".repeat(inset))).toBe(true);
    }
    return lines.map(line => line.slice(inset, inset ? -inset : undefined));
  };
  try {
    expect(check(40, 1)[0]).toContain("Agents");
    outputPad = 0; expect(check(40, 0)[0]).toStartWith("Agents");
    settings = false; expect(check(40, 2)[0]).toContain("Agents");
    component.handleInput("\r");
    const body = check(12, 2);
    expect(body.join(" ")).toContain("abcdefgh");
    expect(body.some(line => line.includes("─"))).toBe(true);
    component.handleInput("i"); expect(check(40, 2).join(" ")).toContain("Worker ID");
    component.handleInput("x"); expect(check(40, 2).join(" ")).toContain("confirm");
    component.handleInput("n"); component.handleInput("s");
    expect(check(40, 2)[0]).toContain("Steer worker");
    component.handleInput("hello"); check(40, 2);
    for (const width of [0, 1, 2, 3, 5]) check(width, Math.min(editorPadding, Math.max(0, Math.floor((width - 1) / 2))));
    component.handleInput("\x1b"); await pending;
  } finally { handlers.session_shutdown({}, ctx); }
});
