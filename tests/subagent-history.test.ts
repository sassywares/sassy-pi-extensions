import { describe, expect, it } from "bun:test";
import { AgentHistory, transcriptStream } from "../extensions/subagent/history.ts";

describe("agent history", () => {
	it("streams assistant text and deduplicates tool completions by id", () => {
		const row = new AgentHistory().create('worker', 'task').row;
		const record = transcriptStream(row);
		record({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'Hello' } });
		record({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] } });
		record({ type: 'tool_execution_start', toolCallId: 'a', toolName: 'bash', args: { command: 'pwd' } });
		record({ type: 'tool_execution_start', toolCallId: 'b', toolName: 'read', args: { path: 'file.ts' } });
		record({ type: 'tool_execution_end', toolCallId: 'a', result: { content: [{ type: 'text', text: 'failed' }] }, isError: true });
		record({ type: 'message_end', message: { role: 'toolResult', toolCallId: 'a', content: [{ type: 'text', text: 'failed' }], isError: true } });
		record({ type: 'tool_result_end', message: { toolCallId: 'b', content: [{ type: 'text', text: 'contents' }] } });
		expect(row.entries).toEqual([
			{ kind: 'assistant', text: 'Hello' },
			{ kind: 'tool', id: 'a', name: 'bash', summary: 'pwd', output: 'failed', state: 'error' },
			{ kind: 'tool', id: 'b', name: 'read', summary: 'file.ts', output: 'contents', state: 'success' },
		]);
	});
	it("uses authoritative results and bounds retained transcript text", () => {
		const row = new AgentHistory().create('worker', 'task').row;
		const record = transcriptStream(row);
		record({ type: 'tool_result_end', message: { toolCallId: 'a', content: [{ text: 'long preliminary output' }] } });
		record({ type: 'tool_execution_end', toolCallId: 'a', result: { content: [{ text: 'short' }] } });
		const tool = row.entries![0];
		expect(tool.kind === 'tool' && tool.output).toBe('short');
		record({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'x'.repeat(50000) } });
		const assistant = row.entries![1];
		expect(assistant.kind === 'assistant' && assistant.text.length).toBe(16384);
	});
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
