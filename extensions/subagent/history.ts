import { randomUUID } from "node:crypto";

export type AgentRow = { id: string; dispatchId?: string; role: string; task: string; activity: string; steerReady?: boolean; status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'timeout'; input: number; output: number; startedAt: number; endedAt?: number; lines: string[] };

export const isLiveAgent = (row: AgentRow) => row.status === "queued" || row.status === "running";

export class AgentHistory {
	private rows = new Map<string, { row: AgentRow; controller: AbortController }>();

	create(role: string, task: string, dispatchId?: string) {
		const row: AgentRow = { id: randomUUID(), dispatchId, role, task, activity: "Queued", status: "queued", input: 0, output: 0, startedAt: Date.now(), lines: [`Task: ${task}`] };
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
