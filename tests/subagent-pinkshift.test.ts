import { expect, spyOn, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { PinkshiftChildren } from "../extensions/subagent/pinkshift.ts";

const virtual = { provider: "pinkshift", id: "general", api: "pi-virtual" } as any;
const physical = { ...virtual, api: "physical" };
const provider = "pinkshift-child-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const context = JSON.stringify({ launch: { provider } });
const launch = { extension: import.meta.path, provider, context };
const processStub = () => new EventEmitter() as ChildProcess;

test("physical and unowned virtual launches keep the original invocation", () => {
  const events = new EventEmitter();
  const children = new PinkshiftChildren(events as any);
  let requests = 0;
  events.on("pinkshift:prepare-child", () => requests++);
  const original = process.env.PINKSHIFT_DELEGATION_CONTEXT;
  try {
    process.env.PINKSHIFT_DELEGATION_CONTEXT = "stale";
    for (const model of [physical, virtual]) {
      children.spawn(model, "/child", {} as any, {}, prepared => {
        expect(prepared.kind).toBe("ordinary");
        expect(prepared.args).toBeUndefined();
        expect(prepared.env.PINKSHIFT_DELEGATION_CONTEXT).toBeUndefined();
        expect(prepared.env.PATH).toBe(process.env.PATH);
        return processStub();
      });
    }
    expect(process.env.PINKSHIFT_DELEGATION_CONTEXT).toBe("stale");
    expect(requests).toBe(1);
  } finally {
    if (original === undefined) delete process.env.PINKSHIFT_DELEGATION_CONTEXT;
    else process.env.PINKSHIFT_DELEGATION_CONTEXT = original;
  }
});

test("a resolved profile sends an exact pin and level; rejection or invalid launch never spawns", async () => {
  const events = new EventEmitter();
  const children = new PinkshiftChildren(events as any);
  const resolved = { model: "fixture/team/model", profile: "fixed", thinking: "high" };
  let started = 0, released = 0;
  const child = processStub();
  const run = () => children.spawn(virtual, "/child", { profiles: [resolved] } as any, resolved, prepared => {
    started++;
    expect(prepared.args?.slice(-2)).toEqual(["--thinking", "high"]);
    return child;
  });
  events.once("pinkshift:prepare-child", req => req.reply({ error: "profile conflicts with provider scope" }));
  expect(run).toThrow("conflicts with provider scope");
  const release = () => released++;
  events.once("pinkshift:prepare-child", req => req.reply({ ...launch, extension: "untrusted.ts", release }));
  expect(run).toThrow("Invalid Pinkshift");
  expect(started).toBe(0);
  expect(released).toBe(1);
  events.once("pinkshift:prepare-child", req => {
    expect(req.selection).toEqual({ kind: "pin", profile: "fixed", pin: { provider: "fixture", model: "team/model", thinkingLevel: "high" } });
    req.reply({ ...launch, release });
  });
  run();
  child.emit("error", new Error("spawn failed"));
  child.emit("close", 1);
  await children.drain();
  expect(released).toBe(2);
});

test("spawn failure releases a pin; bounded shutdown reports an orphan and holds its lease through exit", async () => {
  const events = new EventEmitter();
  const children = new PinkshiftChildren(events as any);
  const agent = { model: "fixture/small" };
  let releases = 0;
  events.on("pinkshift:prepare-child", req => {
    expect(req.selection.pin.provider).toBe("fixture");
    req.reply({ ...launch, release: () => releases++ });
  });
  expect(() => children.spawn(virtual, "/child", agent as any, agent, () => { throw new Error("spawn failed"); })).toThrow("spawn failed");
  expect(releases).toBe(1);
  const child = Object.assign(processStub(), { pid: 123 });
  children.spawn(virtual, "/child", agent as any, agent, () => child);
  child.emit("error", new Error("kill failed"));
  const warning = spyOn(console, "error").mockImplementation(() => {});
  try {
    await children.drain(10);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("orphan workers (PID: 123)"));
  } finally { warning.mockRestore(); }
  expect(releases).toBe(1);
  child.emit("exit", 1);
  child.emit("close", 1);
  await children.drain();
  expect(releases).toBe(2);
});
