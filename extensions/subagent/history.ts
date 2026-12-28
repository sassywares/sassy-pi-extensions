import { randomUUID } from "node:crypto";

export type TranscriptEntry = { kind: 'assistant'; text: string } | { kind: 'tool'; id: string; name: string; summary: string; output: string; state: 'running' | 'success' | 'error' };
export type AgentRow = { id: string; dispatchId?: string; role: string; task: string; activity: string; steerReady?: boolean; userMessages?: number; status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout'; input: number; output: number; startedAt: number; endedAt?: number; lines: string[]; entries?: TranscriptEntry[] };

function resultText(value: any): string {
	if (typeof value === 'string') return value;
	if (Array.isArray(value)) return value.map(resultText).filter(Boolean).join('\n');
	if (!value || typeof value !== 'object') return '';
	if (typeof value.text === 'string') return value.text;
	return resultText(value.content) || (typeof value.error === 'string' ? value.error : '');
}

export function transcriptStream(row: AgentRow) {
	const entries = row.entries ??= [];
	const sources = new Map<string, number>();
	const limit = 16384;
	let assistant: Extract<TranscriptEntry, { kind: 'assistant' }> | undefined;
	const tools = new Map<string, Extract<TranscriptEntry, { kind: 'tool' }>>();
	return (event: any) => {
		if (entries.length > 200) { entries.splice(0, entries.length - 200); for (const [id, tool] of tools) if (!entries.includes(tool)) { tools.delete(id); sources.delete(id); } }
		if (event.type === 'message_update' && event.assistantMessageEvent?.type === 'text_delta' && typeof event.assistantMessageEvent.delta === 'string') {
			if (!assistant) { assistant = { kind: 'assistant', text: '' }; entries.push(assistant); }
			assistant.text = (assistant.text + event.assistantMessageEvent.delta).slice(-limit);
		} else if (event.type === 'tool_execution_start' && typeof event.toolCallId === 'string') {
			assistant = undefined;
			if (!tools.has(event.toolCallId)) {
				const args = event.args;
				const summary = [args?.path, args?.file_path, args?.command].find(value => typeof value === 'string') ?? '';
				const tool: Extract<TranscriptEntry, { kind: 'tool' }> = { kind: 'tool', id: event.toolCallId, name: event.toolName ?? 'unknown', summary, output: '', state: 'running' };
				tools.set(tool.id, tool); entries.push(tool);
			}
		} else if (event.type === 'message_end' && event.message?.role === 'assistant') {
			const text = resultText(event.message.content);
			if (!assistant?.text && text) entries.push({ kind: 'assistant', text: text.slice(0, limit) });
			if (event.message.errorMessage) entries.push({ kind: 'assistant', text: String(event.message.errorMessage).slice(0, limit) });
			assistant = undefined;
		}
		const message = event.type === 'message_end' && event.message?.role === 'toolResult' || event.type === 'tool_result_end' ? event.message : undefined;
		if (event.type === 'tool_execution_end' || message) {
			const id = event.toolCallId ?? message?.toolCallId;
			if (typeof id !== 'string') return;
			let tool = tools.get(id);
			if (!tool) { tool = { kind: 'tool', id, name: event.toolName ?? message?.toolName ?? 'unknown', summary: '', output: '', state: 'running' }; tools.set(id, tool); entries.push(tool); }
			const output = resultText(event.type === 'tool_execution_end' ? event.result : message);
			const priority = event.type === 'tool_execution_end' ? 2 : 1;
			if (output && (event.isError || message?.isError || (tool.state !== 'error' && priority >= (sources.get(id) ?? 0)))) { tool.output = output.slice(0, limit); sources.set(id, priority); }
			if (event.isError || message?.isError) tool.state = 'error';
			else if (tool.state !== 'error') tool.state = 'success';
		}
	};
}

export const isLiveAgent = (row: AgentRow) => row.status === "queued" || row.status === "running";

export class AgentHistory {
	private rows = new Map<string, { row: AgentRow; controller: AbortController }>();

	create(role: string, task: string, dispatchId?: string) {
		const row: AgentRow = { id: randomUUID(), dispatchId, role, task, activity: "Queued", status: "queued", input: 0, output: 0, startedAt: Date.now(), lines: [`Task: ${task}`], entries: [] };
		const controller = new AbortController();
		this.rows.set(row.id, { row, controller });
		return { row, controller };
	}

	list(): AgentRow[] { return Array.from(this.rows.values(), ({ row }) => row); }
	get(id: string): AgentRow | undefined { return this.rows.get(id)?.row; }
	cancel(id: string): void {
		const entry = this.rows.get(id);
		if (entry && isLiveAgent(entry.row)) entry.controller.abort();
	}
}
