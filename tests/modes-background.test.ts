import { describe, expect, test } from "bun:test";
import modesExtension from "../extensions/modes/index.ts";

describe("modes and background subagents", () => {
	test("restores mode, warns about live work and blocks launches even when configured", async () => {
		const handlers = new Map<string, Function>();
		const commands = new Map<string, Function>();
		const listeners = new Map<string, Function[]>();
		const emitted: unknown[] = [];
		const notices: string[] = [];
		const pi: any = {
			events: {
				on: (name: string, fn: Function) => listeners.set(name, [...(listeners.get(name) ?? []), fn]),
				emit: (name: string, data: unknown) => {
					if (name === "sassy:mode") emitted.push(data);
					for (const fn of listeners.get(name) ?? []) fn(data);
				},
			},
			on: (name: string, fn: Function) => handlers.set(name, fn),
			registerCommand: (name: string, options: any) => commands.set(name, options.handler),
			registerFlag: () => {}, registerShortcut: () => {}, appendEntry: () => {},
			getFlag: () => false, getAllTools: () => [{ name: "subagent" }, { name: "read" }],
			getActiveTools: () => ["subagent", "read"], setActiveTools: () => {},
		};
		const ctx: any = {
			cwd: process.cwd(),
			sessionManager: { getEntries: () => [{ type: "custom", customType: "modes", data: { mode: "ask" } }] },
			ui: { theme: { fg: (_: string, text: string) => text }, setStatus: () => {}, notify: (text: string) => notices.push(text) },
		};
		const oldBash = process.env.PI_MODES_BASH;
		const oldTools = process.env.PI_MODES_ASK_TOOLS;
		process.env.PI_MODES_BASH = "off";
		process.env.PI_MODES_ASK_TOOLS = "subagent";
		try {
			modesExtension(pi);
			await handlers.get("session_start")!({}, ctx);
			expect(emitted.at(-1)).toEqual({ mode: "ask" });
			expect((await handlers.get("tool_call")!({ toolName: "subagent" })).block).toBe(true);
			await commands.get("work")!("", ctx);
			pi.events.emit("sassy:subagent-activity", { active: 1, pending: 2 });
			await commands.get("ask")!("", ctx);
			expect(emitted.at(-1)).toEqual({ mode: "ask" });
			expect(notices.at(-1)).toContain("1 running, 2 queued");
			const prompt = await handlers.get("before_agent_start")!({ messageType: "user" });
			expect(prompt.message.content).toContain("Running workers can still modify files");
			const completion = await handlers.get("before_agent_start")!({ messageType: "custom", message: { customType: "sassy-subagent-result" } });
			expect(completion.message.content).toContain("Running workers can still modify files");
			await commands.get("work")!("", ctx);
			const workCompletion = await handlers.get("before_agent_start")!({ messageType: "custom", message: { customType: "sassy-subagent-result" } });
			expect(workCompletion.message.customType).toContain("work");
			await commands.get("ask")!("", ctx);
			pi.events.emit("sassy:subagent-activity", { active: 0, pending: 0 });
			const cleared = await handlers.get("before_agent_start")!({ messageType: "user" });
			expect(cleared.message.content).not.toContain("Running workers can still modify files");
		} finally {
			if (oldBash === undefined) delete process.env.PI_MODES_BASH; else process.env.PI_MODES_BASH = oldBash;
			if (oldTools === undefined) delete process.env.PI_MODES_ASK_TOOLS; else process.env.PI_MODES_ASK_TOOLS = oldTools;
		}
	});
});
