import { describe, expect, it } from "bun:test";
import { AgentHistory } from "../extensions/subagent/history.ts";

describe("agent history", () => {
	it("keeps stable rows and cancels only the selected live worker", () => {
		const history = new AgentHistory();
		const first = history.create("worker", "first task");
		const second = history.create("worker", "second task");
		expect(history.list().map((row) => row.id)).toEqual([first.row.id, second.row.id]);
		expect(history.list()[0].lines).toEqual(["Task: first task"]);
		history.cancel(first.row.id);
		expect(first.controller.signal.aborted).toBe(true);
		expect(second.controller.signal.aborted).toBe(false);
		second.row.status = "completed";
		history.cancel(second.row.id);
		expect(second.controller.signal.aborted).toBe(false);
	});
});
