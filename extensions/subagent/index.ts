/**
 * Subagent Tool - Delegate tasks to specialized agents
 *
 * Spawns a separate `pi` process for each subagent invocation,
 * giving it an isolated context window.
 *
 * Supports three modes:
 *   - Single: { agent: "name", task: "..." }
 *   - Parallel: { tasks: [{ agent: "name", task: "..." }, ...] }
 *   - Chain: { chain: [{ agent: "name", task: "... {previous} ..." }, ...] }
 *
 * Uses JSON mode to capture structured output from subagents.
 */

import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { JobScheduler } from "./jobs.ts";
import { PinkshiftChildren } from "./pinkshift.ts";
import { AgentHistory, isLiveAgent, transcriptStream, type AgentRow } from "./history.ts";
import { installAgentUI } from "./agent-ui.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentToolResult, ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import { StringEnum } from "@earendil-works/pi-ai";
import {
	CONFIG_DIR_NAME,
	type ExtensionAPI,
	type ExtensionContext,
	formatReadLineRange,
	getAgentDir,
	getMarkdownTheme,
	withFileMutationQueue,
} from "@earendil-works/pi-coding-agent";
import { Container, Key, Markdown, Spacer, Text, visibleWidth, truncateToWidth } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import {
	type AgentConfig,
	type AgentScope,
	DEFAULT_PROFILE,
	type ModelDefaults,
	discoverAgents,
	resolveAgentModel,
	resolveProfileSelection,
	withProfile,
} from "./agents.ts";

const MAX_PARALLEL_TASKS = 8;
const MAX_CONCURRENCY = readNonNegativeInt(process.env.PI_SUBAGENT_CONCURRENCY, 3) || 3;
const IDLE_TIMEOUT_MS = readNonNegativeInt(process.env.PI_SUBAGENT_IDLE_TIMEOUT_MS, 120_000);
// Ceiling for one tool phase (while any tool is in flight). Bash has no default timeout in Pi,
// so the idle watchdog being paused must not mean "wait forever". 0 disables only this ceiling.
const TOOL_TIMEOUT_MS = readNonNegativeInt(process.env.PI_SUBAGENT_TOOL_TIMEOUT_MS, 1_800_000);
const COLLAPSED_ITEM_COUNT = 10;
const PER_TASK_OUTPUT_CAP = 50 * 1024;

function boundedCommand(command: string, args: string[]): Promise<string> {
	return new Promise((resolve) => {
		const child = execFile(command, args, { timeout: 2000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (_error, stdout) => {
			clearTimeout(timer);
			resolve(stdout ?? "");
		});
		const timer = setTimeout(() => {
			try { child.kill("SIGKILL"); } catch { /* already gone */ }
			resolve("");
		}, 2500);
	});
}

async function cleanupOwnedTree(pid: number): Promise<void> {
	if (process.platform === "win32") {
		await boundedCommand("taskkill", ["/PID", String(pid), "/T", "/F"]);
		return;
	}
	const listing = await boundedCommand("ps", ["-A", "-o", "pid=", "-o", "ppid=", "-o", "lstart="]);
	const children = new Map<number, number[]>();
	const identities = new Map<number, string>();
	for (const line of listing.split("\n")) {
		const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
		if (!match) continue;
		const child = Number(match[1]), parent = Number(match[2]);
		identities.set(child, match[3]);
		const siblings = children.get(parent) ?? [];
		siblings.push(child);
		children.set(parent, siblings);
	}
	const descendants: number[] = [];
	const seen = new Set([pid]);
	const pending = [pid];
	while (pending.length) {
		for (const child of children.get(pending.pop()!) ?? []) {
			if (seen.has(child)) continue;
			seen.add(child);
			descendants.push(child);
			pending.push(child);
		}
	}
	const send = async (sig: NodeJS.Signals) => {
		const current = await boundedCommand("ps", ["-A", "-o", "pid=", "-o", "lstart="]);
		const live = new Map<number, string>();
		for (const line of current.split("\n")) {
			const match = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
			if (match) live.set(Number(match[1]), match[2]);
		}
		if (identities.has(pid) && identities.get(pid) === live.get(pid)) {
			try { process.kill(-pid, sig); } catch { /* already gone */ }
		}
		for (const child of [...descendants, pid]) {
			if (!identities.has(child) || identities.get(child) !== live.get(child)) continue;
			try { process.kill(child, sig); } catch { /* already gone */ }
		}
	};
	await send("SIGTERM");
	await new Promise<void>((resolve) => setTimeout(resolve, 5000));
	await send("SIGKILL");
}

/**
 * Tool call ids in flight after a child JSON event. Start adds the id (a duplicate is harmless),
 * end removes it (an unknown id is ignored), and turn_end clears the set: Pi awaits every tool
 * before ending its turn, so a missed end must not pause the idle watchdog for the rest of the run.
 * Returns the same set when nothing changed.
 */
export function nextToolsInFlight(
	current: ReadonlySet<string>,
	event: { type?: unknown; toolCallId?: unknown },
): ReadonlySet<string> {
	const id = typeof event.toolCallId === "string" ? event.toolCallId : undefined;
	if (event.type === "tool_execution_start" && id !== undefined) {
		return current.has(id) ? current : new Set(current).add(id);
	}
	if (event.type === "tool_execution_end" && id !== undefined) {
		if (!current.has(id)) return current;
		const next = new Set(current);
		next.delete(id);
		return next;
	}
	if (event.type === "turn_end") return current.size === 0 ? current : new Set();
	return current;
}

/** The idle watchdog runs only while no tool is executing. */
export function shouldArmIdleWatchdog(toolsInFlight: number): boolean {
	return toolsInFlight <= 0;
}

/** Which watchdog applies: the idle timeout outside tools, the tool ceiling while one runs. 0 disables that one. */
export function watchdogTimeoutFor(
	toolsInFlight: number,
	idleMs: number,
	toolMs: number,
): { phase: "idle" | "tool"; ms: number } | undefined {
	const phase = shouldArmIdleWatchdog(toolsInFlight) ? "idle" : "tool";
	const ms = phase === "idle" ? idleMs : toolMs;
	return ms > 0 ? { phase, ms } : undefined;
}

function readNonNegativeInt(value: string | undefined, fallback: number): number {
	if (value === undefined || value.trim() === "") return fallback;
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function getTelemetryPath(): string | null {
	const configured = process.env.PI_SUBAGENT_TELEMETRY?.trim();
	if (configured === "0" || configured === "off" || configured === "false") return null;
	if (configured?.startsWith("~/")) return path.join(os.homedir(), configured.slice(2));
	return configured || path.join(getAgentDir(), "subagent-runs.jsonl");
}

function appendSubagentTelemetry(entry: Record<string, unknown>): void {
	const file = getTelemetryPath();
	if (!file) return;
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, { encoding: "utf-8", mode: 0o600 });
	} catch {
		// Telemetry is best-effort; never fail a subagent run because logging failed.
	}
}

function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	return `${(count / 1000000).toFixed(1)}M`;
}

function formatUsageStats(
	usage: {
		input: number;
		output: number;
		cacheRead: number;
		cacheWrite: number;
		cost: number;
		contextTokens?: number;
		turns?: number;
	},
	model?: string,
	profile?: string,
): string {
	const parts: string[] = [];
	if (usage.turns) parts.push(`${usage.turns} turn${usage.turns > 1 ? "s" : ""}`);
	if (usage.input) parts.push(`↑${formatTokens(usage.input)}`);
	if (usage.output) parts.push(`↓${formatTokens(usage.output)}`);
	if (usage.cacheRead) parts.push(`R${formatTokens(usage.cacheRead)}`);
	if (usage.cacheWrite) parts.push(`W${formatTokens(usage.cacheWrite)}`);
	if (usage.cost) parts.push(`$${usage.cost.toFixed(4)}`);
	if (usage.contextTokens && usage.contextTokens > 0) {
		parts.push(`ctx:${formatTokens(usage.contextTokens)}`);
	}
	if (model) parts.push(profile ? `${model} (${profile})` : model);
	return parts.join(" ");
}

function formatToolCall(
	toolName: string,
	args: Record<string, unknown>,
	themeFg: (color: any, text: string) => string,
): string {
	const shortenPath = (p: string) => {
		const home = os.homedir();
		return p.startsWith(home) ? `~${p.slice(home.length)}` : p;
	};

	switch (toolName) {
		case "bash": {
			const command = (args.command as string) || "...";
			const preview = command.length > 60 ? `${command.slice(0, 60)}...` : command;
			return themeFg("muted", "$ ") + themeFg("toolOutput", preview);
		}
		case "read": {
			const rawPath = (args.file_path || args.path || "...") as string;
			const filePath = shortenPath(rawPath);
			const lineRange = formatReadLineRange(args.offset, args.limit);
			let text = themeFg("accent", filePath);
			if (lineRange) {
				text += themeFg("warning", lineRange);
			}
			return themeFg("muted", "read ") + text;
		}
		case "write": {
			const rawPath = (args.file_path || args.path || "...") as string;
			const filePath = shortenPath(rawPath);
			const content = (args.content || "") as string;
			const lines = content.split("\n").length;
			let text = themeFg("muted", "write ") + themeFg("accent", filePath);
			if (lines > 1) text += themeFg("dim", ` (${lines} lines)`);
			return text;
		}
		case "edit": {
			const rawPath = (args.file_path || args.path || "...") as string;
			return themeFg("muted", "edit ") + themeFg("accent", shortenPath(rawPath));
		}
		case "ls": {
			const rawPath = (args.path || ".") as string;
			return themeFg("muted", "ls ") + themeFg("accent", shortenPath(rawPath));
		}
		case "find": {
			const pattern = (args.pattern || "*") as string;
			const rawPath = (args.path || ".") as string;
			return themeFg("muted", "find ") + themeFg("accent", pattern) + themeFg("dim", ` in ${shortenPath(rawPath)}`);
		}
		case "grep": {
			const pattern = (args.pattern || "") as string;
			const rawPath = (args.path || ".") as string;
			return (
				themeFg("muted", "grep ") +
				themeFg("accent", `/${pattern}/`) +
				themeFg("dim", ` in ${shortenPath(rawPath)}`)
			);
		}
		default: {
			const argsStr = JSON.stringify(args);
			const preview = argsStr.length > 50 ? `${argsStr.slice(0, 50)}...` : argsStr;
			return themeFg("accent", toolName) + themeFg("dim", ` ${preview}`);
		}
	}
}

interface UsageStats {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
	contextTokens: number;
	turns: number;
}

interface SingleResult {
	agent: string;
	agentSource: "user" | "project" | "unknown";
	task: string;
	exitCode: number;
	messages: Message[];
	stderr: string;
	usage: UsageStats;
	model?: string;
	profile?: string;
	stopReason?: string;
	errorMessage?: string;
	step?: number;
	status?: "completed" | "failed" | "cancelled" | "timeout";
}

interface SubagentDetails {
	mode: "single" | "parallel" | "chain";
	agentScope: AgentScope;
	projectAgentsDir: string | null;
	results: SingleResult[];
}

function getFinalOutput(messages: Message[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		const msg = messages[i];
		if (msg.role === "assistant") {
			for (const part of msg.content) {
				if (part.type === "text") return part.text;
			}
		}
	}
	return "";
}

function isFailedResult(result: SingleResult): boolean {
	return result.exitCode !== 0 || result.stopReason === "error" || result.stopReason === "aborted";
}

function getResultOutput(result: SingleResult): string {
	if (isFailedResult(result)) {
		return result.errorMessage || result.stderr || getFinalOutput(result.messages) || "(no output)";
	}
	return getFinalOutput(result.messages) || "(no output)";
}

function truncateParallelOutput(output: string): string {
	const byteLength = Buffer.byteLength(output, "utf8");
	if (byteLength <= PER_TASK_OUTPUT_CAP) return output;

	let truncated = output.slice(0, PER_TASK_OUTPUT_CAP);
	while (Buffer.byteLength(truncated, "utf8") > PER_TASK_OUTPUT_CAP) {
		truncated = truncated.slice(0, -1);
	}
	return `${truncated}\n\n[Output truncated: ${byteLength - Buffer.byteLength(truncated, "utf8")} bytes omitted. Full output preserved in tool details.]`;
}

type DisplayItem = { type: "text"; text: string } | { type: "toolCall"; name: string; args: Record<string, any> };

function getDisplayItems(messages: Message[]): DisplayItem[] {
	const items: DisplayItem[] = [];
	for (const msg of messages) {
		if (msg.role === "assistant") {
			for (const part of msg.content) {
				if (part.type === "text") items.push({ type: "text", text: part.text });
				else if (part.type === "toolCall") items.push({ type: "toolCall", name: part.name, args: part.arguments });
			}
		}
	}
	return items;
}

async function writePromptToTempFile(agentName: string, prompt: string): Promise<{ dir: string; filePath: string }> {
	const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pi-subagent-"));
	const safeName = agentName.replace(/[^\w.-]+/g, "_");
	const filePath = path.join(tmpDir, `prompt-${safeName}.md`);
	await withFileMutationQueue(filePath, async () => {
		await fs.promises.writeFile(filePath, prompt, { encoding: "utf-8", mode: 0o600 });
	});
	return { dir: tmpDir, filePath };
}

function getPiInvocation(args: string[]): { command: string; args: string[] } {
	const currentScript = process.argv[1];
	const isBunVirtualScript = currentScript?.startsWith("/$bunfs/root/");
	if (currentScript && !isBunVirtualScript && fs.existsSync(currentScript)) {
		return { command: process.execPath, args: [currentScript, ...args] };
	}

	const execName = path.basename(process.execPath).toLowerCase();
	const isGenericRuntime = /^(node|bun)(\.exe)?$/.test(execName);
	if (!isGenericRuntime) {
		return { command: process.execPath, args };
	}

	return { command: "pi", args };
}

type OnUpdateCallback = (partial: AgentToolResult<SubagentDetails>) => void;

type DispatchDefaults = ModelDefaults;

function validateAgent(agents: AgentConfig[], agentName: string, task: string, dispatchDefaults: DispatchDefaults, step?: number): SingleResult | undefined {
	const agent = agents.find((a) => a.name === agentName);
	const selection = dispatchDefaults.profile ?? { name: DEFAULT_PROFILE, source: "default" as const };
	const error = agent ? resolveAgentModel(agent, selection, dispatchDefaults).error :
		`Unknown agent: "${agentName}". Available agents: ${agents.map((a) => `"${a.name}"`).join(", ") || "none"}.`;
	if (!error) return undefined;
	return { agent: agentName, agentSource: agent?.source ?? "unknown", task, exitCode: 1, messages: [], stderr: error,
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 },
		...(agent ? { profile: selection.name } : {}), step };
}

async function runSingleAgent(
	scheduler: JobScheduler,
	pinkshift: PinkshiftChildren,
	parentModel: ExtensionContext["model"],
	defaultCwd: string,
	dispatchDefaults: DispatchDefaults,
	agents: AgentConfig[],
	agentName: string,
	task: string,
	cwd: string | undefined,
	step: number | undefined,
	signal: AbortSignal | undefined,
	onUpdate: OnUpdateCallback | undefined,
	makeDetails: (results: SingleResult[]) => SubagentDetails,
	row: AgentRow,
	rpc: boolean,
	registerSteer: (id: string, send: ((message: string) => Promise<string>) | undefined) => void,
): Promise<SingleResult> {
	const validation = validateAgent(agents, agentName, task, dispatchDefaults, step);
	if (validation) return validation;
	const agent = agents.find((a) => a.name === agentName)!;
	const selection = dispatchDefaults.profile ?? { name: DEFAULT_PROFILE, source: "default" as const };
	const resolved = resolveAgentModel(agent, selection, dispatchDefaults);

	const modeArgs = rpc ? ["--mode", "rpc", "--no-session"] : ["--mode", "json", "-p", "--no-session"];
	const args: string[] = [];
	const model = resolved.model;
	const inheritedArgs: string[] = [];
	if (model) inheritedArgs.push("--model", model);
	if (resolved.thinking) inheritedArgs.push("--thinking", resolved.thinking);
	if (agent.tools && agent.tools.length > 0) args.push("--tools", agent.tools.join(","));
	let thinkingLevel = resolved.thinking as ThinkingLevel | undefined;
	let delegated = false;

	let tmpPromptDir: string | null = null;
	let tmpPromptPath: string | null = null;

	const currentResult: SingleResult = {
		agent: agentName,
		agentSource: agent.source,
		task,
		exitCode: 0,
		messages: [],
		stderr: "",
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 },
		model,
		profile: resolved.profile,
		step,
	};

	const runStartedAt = Date.now();
	let wasAborted = false;
	let watchdogKilled = false;
	let watchdogPhase: "idle" | "tool" | null = null;
	let runError: string | undefined;
	let modelMs = 0;
	let toolMs = 0;
	let errorTurns = 0;
	let retries = 0;
	let slowestTurnMs = 0;

	const emitUpdate = () => {
		if (onUpdate) {
			onUpdate({
				content: [{ type: "text", text: getFinalOutput(currentResult.messages) || "(running...)" }],
				details: makeDetails([{ ...currentResult, exitCode: -1 }]),
			});
		}
	};

	try {
		if (agent.systemPrompt.trim()) {
			const tmp = await writePromptToTempFile(agent.name, agent.systemPrompt);
			tmpPromptDir = tmp.dir;
			tmpPromptPath = tmp.filePath;
			args.push("--append-system-prompt", tmpPromptPath);
		}

		if (!rpc) args.push(`Task: ${task}`);
		if (signal?.aborted) throw new Error("Subagent was aborted");

		const exitCode = await scheduler.whenResumed(signal!, () => new Promise<number>((resolve) => {
			if (row) row.startedAt = Date.now();
			const childCwd = cwd ?? defaultCwd;
			const proc = pinkshift.spawn(parentModel, childCwd, agent, resolved, launch => {
				delegated = launch.kind !== "ordinary";
				if (launch.kind === "auto") {
					thinkingLevel = undefined;
					currentResult.profile = undefined;
					currentResult.model = row.model = "Pinkshift";
				}
				const invocation = getPiInvocation([...modeArgs, ...(launch.args ?? inheritedArgs), ...args]);
				return spawn(invocation.command, invocation.args, {
					cwd: childCwd,
					env: launch.env,
					shell: false,
					stdio: [rpc ? "pipe" : "ignore", "pipe", "pipe"],
					detached: process.platform !== "win32",
				});
			});
			let buffer = "";
			let killRequested = false;
			let settled = false;
			let cleanup: Promise<void> | undefined;
			let idleTimer: ReturnType<typeof setTimeout> | undefined;
			let toolTimer: ReturnType<typeof setTimeout> | undefined;
			let toolsInFlight: ReadonlySet<string> = new Set();

			const recordTranscript = transcriptStream(row);
			let rpcSettled = false;
			let promptAccepted = false;
			let sessionEnded = false;
			let eofTimer: ReturnType<typeof setTimeout> | undefined;
			const pending = new Map<string, { command: string; resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
			const failPending = (reason: string) => {
				for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(new Error(reason)); }
				pending.clear();
			};
			const sendCommand = (command: string, message: string): Promise<any> => new Promise((resolve, reject) => {
				if (!proc.stdin || proc.stdin.destroyed || rpcSettled || killRequested) { reject(new Error("Worker is no longer accepting messages.")); return; }
				const id = randomUUID();
				const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Worker ${command} request timed out.`)); }, 30000);
				pending.set(id, { command, resolve, reject, timer });
				proc.stdin.write(`${JSON.stringify({ id, type: command, message })}\n`, (error) => {
					if (!error) return;
					const entry = pending.get(id); if (entry) { clearTimeout(entry.timer); pending.delete(id); entry.reject(error); }
				});
			});
			const finishRpc = () => {
				if (!promptAccepted || !sessionEnded || rpcSettled) return;
				rpcSettled = true;
				row.steerReady = false;
				const last = currentResult.messages.filter(message => message.role === "assistant").at(-1);
				if (last?.role === "assistant" && last.errorMessage) {
					currentResult.stopReason = "error";
					currentResult.errorMessage = last.errorMessage;
				} else if (!currentResult.stopReason || (currentResult.stopReason !== "error" && currentResult.stopReason !== "aborted" && (!last || last.role !== "assistant" || last.stopReason !== "stop"))) {
					currentResult.stopReason = "error";
					currentResult.errorMessage = "Worker settled without a completed final assistant message.";
				}
				registerSteer(row.id, undefined);
				failPending("Worker has settled before the request was acknowledged.");
				proc.stdin?.end();
				eofTimer = setTimeout(() => killProc("Worker did not exit after session settlement."), 30000);
			};

			const settle = (code: number) => {
				if (settled) return;
				settled = true;
				row.steerReady = false;
				registerSteer(row.id, undefined);
				failPending("Worker process closed.");
				if (idleTimer) clearTimeout(idleTimer);
				if (eofTimer) clearTimeout(eofTimer);
				if (toolTimer) clearTimeout(toolTimer);
				resolve(code);
			};

			const killProc = (reason: string) => {
				if (killRequested) return;
				killRequested = true;
				currentResult.stopReason = "error";
				currentResult.errorMessage = reason;
				cleanup = proc.pid ? cleanupOwnedTree(proc.pid) : Promise.resolve();
				void cleanup.then(() => settle(1));
			};

			const armIdleTimer = () => {
				if (killRequested || settled) return;
				if (idleTimer) clearTimeout(idleTimer);
				idleTimer = undefined;
				// A running tool is silent by nature; only the separate tool ceiling applies then.
				if (watchdogTimeoutFor(toolsInFlight.size, IDLE_TIMEOUT_MS, TOOL_TIMEOUT_MS)?.phase !== "idle") return;
				idleTimer = setTimeout(() => {
					if (killRequested || settled) return;
					watchdogKilled = true;
					watchdogPhase = "idle";
					killProc(`Subagent idle for ${IDLE_TIMEOUT_MS}ms; terminated by watchdog.`);
				}, IDLE_TIMEOUT_MS);
			};

			// The tool ceiling starts when the first tool begins and is cleared when the last ends.
			// Output during the tool (including tool_execution_update) deliberately does NOT reset it:
			// a command that streams forever is still a runaway.
			const syncToolTimer = (previous: number) => {
				if (killRequested || settled) return;
				if (toolsInFlight.size === 0 && toolTimer) {
					clearTimeout(toolTimer);
					toolTimer = undefined;
				}
				if (previous === 0 && !toolTimer) {
					const armed = watchdogTimeoutFor(toolsInFlight.size, IDLE_TIMEOUT_MS, TOOL_TIMEOUT_MS);
					if (armed?.phase !== "tool") return;
					toolTimer = setTimeout(() => {
						if (killRequested || settled) return;
						watchdogKilled = true;
						watchdogPhase = "tool";
						killProc(`Subagent tool ran for ${TOOL_TIMEOUT_MS}ms without finishing; terminated by watchdog.`);
					}, armed.ms);
				}
			};

			armIdleTimer();

			const processLine = (line: string) => {
				if (!line.trim()) return;
				let event: any;
				try {
					event = JSON.parse(line);
				} catch {
					return;
				}

				if (rpc && event.type === "response") {
					const entry = pending.get(event.id);
					if (entry && entry.command === event.command) {
						pending.delete(event.id); clearTimeout(entry.timer);
						if (event.success) entry.resolve(event.data); else entry.reject(new Error(event.error || `Worker ${entry.command} failed.`));
					}
					return;
				}
				if (rpc && event.type === "extension_ui_request" && ["select", "confirm", "input", "editor"].includes(event.method)) {
					proc.stdin?.write(`${JSON.stringify({ type: "extension_ui_response", id: event.id, cancelled: true })}\n`);
					return;
				}
				if (rpc && event.type === "agent_settled") {
					sessionEnded = true;
					if (event.aborted) { currentResult.stopReason = "aborted"; currentResult.errorMessage = "Worker session was aborted."; }
					finishRpc();
				}
				recordTranscript(event);
				if ((event.type === "message_start" || event.type === "message_update" || event.type === "message_end") && event.message?.role === "assistant" && typeof event.message.model === "string" && event.message.model) {
					const actual = delegated && event.message.provider ? `${event.message.provider}/${event.message.model}` : event.message.model;
					if (delegated && event.message.thinkingLevel) thinkingLevel = event.message.thinkingLevel;
					row.model = actual;
					if (currentResult.model !== actual) { currentResult.model = actual; emitUpdate(); }
				}
				if (event.type === "message_start" && event.message?.role === "user") row.userMessages = (row.userMessages ?? 0) + 1;
				if (event.type === "tool_execution_start") {
					row.activity = `Tool: ${event.toolName ?? "running"}`;
				} else if (event.type === "tool_execution_end") {
					row.activity = "Thinking";
				}
				const nextInFlight = nextToolsInFlight(toolsInFlight, event);
				if (nextInFlight !== toolsInFlight) {
					const previousCount = toolsInFlight.size;
					toolsInFlight = nextInFlight;
					syncToolTimer(previousCount);
					armIdleTimer();
				}

				if (event.type === "message_end" && event.message) {
					const msg = event.message as Message;
					currentResult.messages.push(msg);

					if (msg.role === "assistant") {
						currentResult.usage.turns++;
						row.activity = "Thinking";
						const usage = msg.usage;
						if (usage) {
							currentResult.usage.input += usage.input || 0;
							currentResult.usage.output += usage.output || 0;
							row.input = currentResult.usage.input;
							row.output = currentResult.usage.output;
							currentResult.usage.cacheRead += usage.cacheRead || 0;
							currentResult.usage.cacheWrite += usage.cacheWrite || 0;
							currentResult.usage.cost += usage.cost?.total || 0;
							currentResult.usage.contextTokens = usage.totalTokens || 0;
						}
						const turnMs = (msg as Message & { durationMs?: number }).durationMs ?? 0;
						modelMs += turnMs;
						slowestTurnMs = Math.max(slowestTurnMs, turnMs);
						if (msg.stopReason === "error" || msg.errorMessage) errorTurns++;
						if (!currentResult.model && msg.model) currentResult.model = msg.model;
						if (msg.stopReason) currentResult.stopReason = msg.stopReason;
						if (msg.errorMessage) currentResult.errorMessage = msg.errorMessage;
					}
					emitUpdate();
				}

				if (event.type === "tool_result_end" && event.message) {
					currentResult.messages.push(event.message as Message);
					const toolDuration = (event.message as Message & { durationMs?: number }).durationMs;
					if (typeof toolDuration === "number") toolMs += toolDuration;
					emitUpdate();
				}

				if (event.type === "auto_retry_start") retries++;
			};

			if (rpc) {
				proc.stdin?.on("error", () => {});
				registerSteer(row.id, async (message) => {
					if (!promptAccepted) throw new Error("Worker is still starting; try steering again when ready.");
					if (sessionEnded) throw new Error("Worker is not currently accepting steering.");
					const data = await sendCommand("steer", message);
					return data?.disposition === "handled" ? `Worker ${row.id}: message handled by an input hook; execution is not confirmed.` : `Worker ${row.id}: steering queued; it has not necessarily been acted upon.`;
				});
				void sendCommand("prompt", `Task: ${task}`).then((data) => {
					if (data?.disposition !== "started") { killProc(`Worker prompt was ${data?.disposition ?? "not started"}; no run was confirmed.`); return; }
					promptAccepted = true; row.steerReady = !sessionEnded; finishRpc();
				}).catch((error) => killProc(`Worker prompt failed: ${error.message}`));
			}
			proc.stdout.on("data", (data) => {
				armIdleTimer();
				buffer += data.toString();
				const lines = buffer.split("\n");
				buffer = lines.pop() || "";
				for (const line of lines) processLine(line);
			});

			proc.stderr.on("data", (data) => {
				armIdleTimer();
				currentResult.stderr += data.toString();
			});

			proc.on("close", (code) => {
				if (buffer.trim()) processLine(buffer);
				if (cleanup) void cleanup.then(() => settle(code ?? 1));
				else {
					if (rpc && !rpcSettled && !killRequested) { currentResult.stopReason = "error"; currentResult.errorMessage = "Worker exited before session settlement."; }
					settle(code ?? (rpc ? 1 : 0));
				}
			});

			proc.on("error", () => {
				if (cleanup) void cleanup.then(() => settle(1));
				else settle(1);
			});

			if (signal) {
				const onAbort = () => {
					wasAborted = true;
					killProc("Subagent was aborted");
				};
				if (signal.aborted) onAbort();
				else signal.addEventListener("abort", onAbort, { once: true });
				proc.on("close", () => signal.removeEventListener("abort", onAbort));
			}
		}));

		currentResult.exitCode = exitCode;
		if (delegated && !rpc && !exitCode && !currentResult.stopReason && !currentResult.messages.some(message => message.role === "assistant")) {
			currentResult.exitCode = 1;
			currentResult.errorMessage = currentResult.stderr || "Pinkshift worker exited without an assistant response.";
		}
		if (watchdogKilled) row.status = "timeout";
		if (wasAborted) throw new Error("Subagent was aborted");
		return currentResult;
	} catch (error) {
		runError = error instanceof Error ? error.message : String(error);
		currentResult.exitCode = currentResult.exitCode || 1;
		throw error;
	} finally {
		appendSubagentTelemetry({
			timestamp: new Date().toISOString(),
			startedAt: new Date(runStartedAt).toISOString(),
			agent: agentName,
			model: currentResult.model ?? model ?? "inherited",
			profile: currentResult.profile ?? selection.name,
			thinkingLevel: thinkingLevel ?? null,
			task: task.replace(/\s+/g, " ").slice(0, 300),
			cwd: cwd ?? defaultCwd,
			exitCode: currentResult.exitCode,
			stopReason: currentResult.stopReason ?? null,
			errorMessage: currentResult.errorMessage ?? runError ?? null,
			errors: errorTurns,
			retries,
			watchdogKilled,
			watchdogPhase,
			aborted: wasAborted,
			durationMs: Date.now() - runStartedAt,
			modelMs,
			toolMs,
			turns: currentResult.usage.turns,
			slowestTurnMs,
			inputTokens: currentResult.usage.input,
			outputTokens: currentResult.usage.output,
			cacheReadTokens: currentResult.usage.cacheRead,
			cacheWriteTokens: currentResult.usage.cacheWrite,
			contextTokens: currentResult.usage.contextTokens,
			cost: currentResult.usage.cost,
			idleTimeoutMs: IDLE_TIMEOUT_MS,
			toolTimeoutMs: TOOL_TIMEOUT_MS,
			concurrency: MAX_CONCURRENCY,
			stderr: currentResult.stderr.trim().slice(-2000),
		});
		if (tmpPromptPath)
			try {
				fs.unlinkSync(tmpPromptPath);
			} catch {
				/* ignore */
			}
		if (tmpPromptDir)
			try {
				fs.rmdirSync(tmpPromptDir);
			} catch {
				/* ignore */
			}
	}
}

const TaskItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task to delegate to the agent" }),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process" })),
	profile: Type.Optional(Type.String({ description: "Profile to use instead of the dispatch default" })),
});

const ChainItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task with optional {previous} placeholder for prior output" }),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process" })),
	profile: Type.Optional(Type.String({ description: "Profile to use instead of the dispatch default" })),
});

const AgentScopeSchema = StringEnum(["user", "project", "both"] as const, {
	description: 'Which agent directories to use. Default: "user". Use "both" to include project-local agents.',
	default: "user",
});

const SubagentParams = Type.Object({
	steer: Type.Optional(Type.String({ description: "Live worker ID or unambiguous prefix of at least 8 characters; never starts a worker." })),
	message: Type.Optional(Type.String({ description: "Message to queue for the targeted worker." })),
	background: Type.Optional(Type.Boolean({ description: "TUI background dispatch (default true); false waits inline." })),
	agent: Type.Optional(Type.String({ description: "Name of the agent to invoke (for single mode)" })),
	task: Type.Optional(Type.String({ description: "Task to delegate (for single mode)" })),
	tasks: Type.Optional(Type.Array(TaskItem, { description: "Array of {agent, task} for parallel execution" })),
	chain: Type.Optional(Type.Array(ChainItem, { description: "Array of {agent, task} for sequential execution" })),
	agentScope: Type.Optional(AgentScopeSchema),
	confirmProjectAgents: Type.Optional(
		Type.Boolean({ description: "Prompt before running project-local agents. Default: true.", default: true }),
	),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process (single mode)" })),
	profile: Type.Optional(
		Type.String({ description: "Model profile to use, e.g. \"anthropic\". Defaults to the project's sassy.profile setting." }),
	),
});

export default function (pi: ExtensionAPI) {
	let scheduler = new JobScheduler(MAX_CONCURRENCY);
	const pinkshift = new PinkshiftChildren(pi.events);
	let history = new AgentHistory();
	const steering = new Map<string, (message: string) => Promise<string>>();
	let mode: "ask" | "work" = "work";
	const steerWorker = async (id: string, message: string): Promise<string> => {
		if (mode === "ask") throw new Error("Steering is blocked in Ask mode.");
		if (id.length < 8 || !message.trim()) throw new Error("Provide a worker ID or prefix of at least 8 characters and a non-empty message.");
		const exact = history.get(id);
		const matches = exact ? [exact] : history.list().filter(row => row.id.startsWith(id));
		if (matches.length > 1) throw new Error(`Ambiguous worker ID prefix ${id}; use the full ID.`);
		const row = matches[0];
		const send = row && steering.get(row.id);
		if (!row || row.status !== "running") throw new Error(`No running steerable worker with ID ${id}.`);
		if (!send || !row.steerReady) throw new Error(`Worker ${row.id} is still starting; try again when ready.`);
		return send(message);
	};
	installAgentUI(pi, () => history.list(), (id) => history.cancel(id), steerWorker);
	let outbox: string[] = [];
	const foreground = new Map<string, () => boolean>();
	const foregroundCalls = new Set<string>();
	const callInvalidators = new Map<string, () => void>();
	const refreshCall = (id: string) => callInvalidators.get(id)?.();
	const handoff = (ctx: Pick<ExtensionContext, "ui">, target = "") => {
		const entries = [...foreground.entries()].reverse();
		for (const [id, transfer] of entries) {
			if (target && id !== target && !id.startsWith(target)) continue;
			if (transfer()) { foreground.delete(id); return; }
			foreground.delete(id);
		}
		ctx.ui.notify("No foreground subagent is available to background.", "info");
	};
	pi.registerShortcut(Key.ctrlShift("b"), { description: "Move foreground subagent to background", handler: async (ctx) => handoff(ctx) });
	pi.registerCommand("background", { description: "Move foreground subagent to background", handler: async (args, ctx) => handoff(ctx, args.trim()) });
	const flush = (ctx: { isIdle(): boolean }) => {
		if (scheduler.isClosed || !ctx.isIdle() || outbox.length === 0) return;
		const content = outbox.shift()!;
		pi.sendMessage({ customType: "sassy-subagent-result", content, display: true }, { triggerTurn: true });
	};
	pi.on("agent_settled", (_event, ctx) => flush(ctx));
	let lastActivity = "";
	const activity = () => {
		const counts = { active: scheduler.active, pending: scheduler.pending };
		const key = `${counts.active}:${counts.pending}`;
		if (key !== lastActivity) { lastActivity = key; pi.events.emit("sassy:subagent-activity", counts); }
	};
	pi.events.on("sassy:mode", (event: unknown) => {
		const next = (event as { mode?: unknown })?.mode;
		if (next !== "ask" && next !== "work") return;
		mode = next;
		scheduler.setPaused(mode === "ask");
		activity();
	});
	const warn = async (_event: unknown, ctx: any) => {
		if (!scheduler.active && !scheduler.pending) return;
		if (ctx.hasUI && !(await ctx.ui.confirm("Leave session?", "Running and queued subagents will be cancelled."))) return { cancel: true };
	};
	pi.on("session_before_switch", warn);
	pi.on("session_before_fork", warn);
	pi.on("session_shutdown", () => { foreground.clear(); foregroundCalls.clear(); callInvalidators.clear(); steering.clear(); scheduler.shutdown(); outbox = []; activity(); return pinkshift.drain(); });
	pi.on("session_start", () => {
		history = new AgentHistory();
		if (scheduler.isClosed) scheduler = new JobScheduler(MAX_CONCURRENCY);
		scheduler.setPaused(mode === "ask");
		lastActivity = "";
		activity();
	});
	pi.registerTool({
		name: "subagent",
		label: "Subagent",
		description: [
			"Delegate tasks to specialized subagents with isolated context.",
			"TUI dispatches run in the background by default. Yield without polling; continue dependent work only after completion confirms success. Set background:false to wait inline.",
			"Steer one existing running worker with {steer: worker ID or unambiguous prefix of at least 8 characters, message: text}; queued is not acted upon. IDs are in acknowledgements and the /agents monitor, including later chain steps.",
			"Modes: single (agent + task), parallel (tasks array), chain (sequential with {previous} placeholder).",
			"Agents with profiles run the profile selected by the `profile` parameter, PI_SASSY_PROFILE, or the sassy.profile setting; agents with a plain model pin it.",
			`Default agent scope is "user" (from ${path.join(getAgentDir(), "agents")}).`,
			`To enable project-local agents in ${CONFIG_DIR_NAME}/agents, set agentScope: "both" (or "project").`,
		].join(" "),
		parameters: SubagentParams,

		async execute(toolCallId, params, signal, onUpdate, ctx) {
			const owner = scheduler;
			if (params.steer !== undefined || params.message !== undefined) {
				if (params.agent !== undefined || params.task !== undefined || params.tasks !== undefined || params.chain !== undefined || params.background !== undefined || params.cwd !== undefined || params.profile !== undefined || params.agentScope !== undefined || params.confirmProjectAgents !== undefined) return { content: [{ type: "text", text: "Steering cannot be combined with dispatch parameters." }], isError: true };
				try { return { content: [{ type: "text", text: await steerWorker(params.steer ?? "", params.message ?? "") }] }; }
				catch (error) { return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true }; }
			}
			const agentScope: AgentScope = params.agentScope ?? "user";
			const selection = resolveProfileSelection(params.profile, pi.getSettings());
			const parentModel = ctx.model;
			const dispatchDefaults: DispatchDefaults = {
				model: parentModel ? `${parentModel.provider}/${parentModel.id}` : undefined,
				thinkingLevel: ctx.thinkingLevel,
				profile: selection,
			};
			const discovery = discoverAgents(ctx.cwd, agentScope);
			const agents = discovery.agents;
			const confirmProjectAgents = params.confirmProjectAgents ?? true;

			const hasChain = (params.chain?.length ?? 0) > 0;
			const hasTasks = (params.tasks?.length ?? 0) > 0;
			const hasSingle = Boolean(params.agent && params.task);
			const modeCount = Number(hasChain) + Number(hasTasks) + Number(hasSingle);

			const makeDetails =
				(mode: "single" | "parallel" | "chain") =>
				(results: SingleResult[]): SubagentDetails => ({
					mode,
					agentScope,
					projectAgentsDir: discovery.projectAgentsDir,
					results,
				});

			if (modeCount !== 1) {
				const available = agents.map((a) => `${a.name} (${a.source})`).join(", ") || "none";
				return {
					content: [
						{
							type: "text",
							text: `Invalid parameters. Provide exactly one mode.\nAvailable agents: ${available}`,
						},
					],
					details: makeDetails("single")([]),
				};
			}

			if (
				(agentScope === "project" || agentScope === "both") &&
				confirmProjectAgents &&
				ctx.hasUI &&
				!ctx.isProjectTrusted()
			) {
				const requestedAgentNames = new Set<string>();
				if (params.chain) for (const step of params.chain) requestedAgentNames.add(step.agent);
				if (params.tasks) for (const t of params.tasks) requestedAgentNames.add(t.agent);
				if (params.agent) requestedAgentNames.add(params.agent);

				const projectAgentsRequested = Array.from(requestedAgentNames)
					.map((name) => agents.find((a) => a.name === name))
					.filter((a): a is AgentConfig => a?.source === "project");

				if (projectAgentsRequested.length > 0) {
					const names = projectAgentsRequested.map((a) => a.name).join(", ");
					const dir = discovery.projectAgentsDir ?? "(unknown)";
					const ok = await ctx.ui.confirm(
						"Run project-local agents?",
						`Agents: ${names}\nSource: ${dir}\n\nProject agents are repo-controlled. Only continue for trusted repositories.`,
					);
					if (!ok)
						return {
							content: [{ type: "text", text: "Canceled: project-local agents not approved." }],
							details: makeDetails(hasChain ? "chain" : hasTasks ? "parallel" : "single")([]),
						};
				}
			}

			if (params.tasks && params.tasks.length > MAX_PARALLEL_TASKS) return {
				content: [{ type: "text", text: `Too many parallel tasks (${params.tasks.length}). Max is ${MAX_PARALLEL_TASKS}.` }], details: makeDetails("parallel")([]),
			};
			if (mode === "ask" || owner.isClosed || scheduler !== owner) return {
				content: [{ type: "text", text: mode === "ask" ? "Subagent launches are blocked in Ask mode." : "Subagent session is closed." }],
				details: makeDetails(hasChain ? "chain" : hasTasks ? "parallel" : "single")([]), isError: true,
			};
			if (params.agent && params.task) {
				const invalid = validateAgent(agents, params.agent, params.task, dispatchDefaults);
				if (invalid) return { content: [{ type: "text", text: `Agent failed: ${getResultOutput(invalid)}` }], details: makeDetails("single")([invalid]), isError: true };
			}
			const background = ctx.mode === "tui" && params.background !== false;
			let detached = background;
			const update: OnUpdateCallback | undefined = background ? undefined : (partial) => {
				if (detached || scheduler !== owner || owner.isClosed) return;
				onUpdate?.(partial);
			};
			const dispatchController = new AbortController();
			const abortFromCaller = () => dispatchController.abort();
			if (!background && signal) {
				if (signal.aborted) abortFromCaller();
				else signal.addEventListener("abort", abortFromCaller, { once: true });
			}
			const dispatchSignal = dispatchController.signal;
			const id = randomUUID();
			const runScheduled = async (defaults: DispatchDefaults, agent: string, task: string, cwd: string | undefined, step: number | undefined, onChildUpdate: OnUpdateCallback | undefined, details: (results: SingleResult[]) => SubagentDetails) => {
				const { row, controller } = history.create(agent, task, id);
				const config = agents.find(a => a.name === agent);
				const selected = config && resolveAgentModel(config, defaults.profile ?? { name: DEFAULT_PROFILE, source: "default" as const }, defaults).model;
				row.model = selected?.includes("/") ? selected.slice(selected.indexOf("/") + 1) : selected;
				const childSignal = AbortSignal.any([dispatchSignal, controller.signal]);
				const promise = owner.run(async (sessionSignal) => {
					row.status = "running";
					row.activity = "Thinking";
					if (scheduler === owner) activity();
					return runSingleAgent(owner, pinkshift, parentModel, ctx.cwd, defaults, agents, agent, task, cwd, step, sessionSignal, onChildUpdate, details, row, ctx.mode === "tui", (_workerId, send) => { if (send && scheduler === owner && !owner.isClosed) steering.set(row.id, send); else steering.delete(row.id); });
				}, childSignal);
				if (scheduler === owner) activity();
				try {
					const result = await promise;
					if (row.status !== "timeout") row.status = isFailedResult(result) ? "failed" : "completed";
					result.status = row.status;
					if (isFailedResult(result)) { const text = getResultOutput(result); if (text) row.entries?.push({ kind: 'assistant', text: text.slice(0, 16384) }); }
					return result;
				} catch (error) {
					row.status = childSignal.aborted || owner.isClosed ? "cancelled" : "failed";
					row.entries?.push({ kind: 'assistant', text: String(error) });
					return { agent, agentSource: agents.find(a => a.name === agent)?.source ?? "unknown", task, step, exitCode: 1, messages: [], stderr: String(error), status: row.status, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 } } as SingleResult;
				} finally {
					row.activity = row.status;
					if (row.startedAt !== undefined) row.endedAt = Date.now();
					if (scheduler === owner) activity();
				}
			};
			const dispatch = async () => {
			if (params.chain && params.chain.length > 0) {
				const results: SingleResult[] = [];
				let previousOutput = "";

				for (let i = 0; i < params.chain.length; i++) {
					const step = params.chain[i];
					const taskWithContext = step.task.replace(/\{previous\}/g, previousOutput);

					// Create update callback that includes all previous results
					const chainUpdate: OnUpdateCallback | undefined = update
						? (partial) => {
								// Combine completed results with current streaming result
								const currentResult = partial.details?.results[0];
								if (currentResult) {
									const allResults = [...results, currentResult];
									update!({
										content: partial.content,
										details: makeDetails("chain")(allResults),
									});
								}
							}
						: undefined;

					const result = await runScheduled(
						withProfile(dispatchDefaults, step.profile),
						step.agent,
						taskWithContext,
						step.cwd,
						i + 1,
						chainUpdate,
						makeDetails("chain"),
					);
					results.push(result);

					const isError = isFailedResult(result);
					if (isError) {
						const errorMsg = getResultOutput(result);
						return {
							content: [{ type: "text", text: `Chain stopped at step ${i + 1} (${step.agent}) ${result.status ?? "failed"}: ${errorMsg}` }],
							details: makeDetails("chain")(results),
							isError: true,
						};
					}
					previousOutput = getFinalOutput(result.messages);
				}
				return {
					content: [{ type: "text", text: getFinalOutput(results[results.length - 1].messages) || "(no output)" }],
					details: makeDetails("chain")(results),
				};
			}

			if (params.tasks && params.tasks.length > 0) {
				// Track all results for streaming updates
				const allResults: SingleResult[] = update ? new Array(params.tasks.length) : [];

				// Initialize placeholder results
				for (let i = 0; update && i < params.tasks.length; i++) {
					allResults[i] = {
						agent: params.tasks[i].agent,
						agentSource: "unknown",
						task: params.tasks[i].task,
						exitCode: -1, // -1 = still running
						messages: [],
						stderr: "",
						usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 },
					};
				}

				const emitParallelUpdate = () => {
					if (update) {
						const running = allResults.filter((r) => r.exitCode === -1).length;
						const done = allResults.filter((r) => r.exitCode !== -1).length;
						update!({
							content: [
								{ type: "text", text: `Parallel: ${done}/${allResults.length} done, ${running} running...` },
							],
							details: makeDetails("parallel")([...allResults]),
						});
					}
				};

				const results = await Promise.all(params.tasks.map(async (t, index): Promise<SingleResult> => {
					try {
					const result = await runScheduled(
						withProfile(dispatchDefaults, t.profile),
						t.agent,
						t.task,
						t.cwd,
						undefined,
						update ? (partial) => {
							if (partial.details?.results[0]) {
								allResults[index] = partial.details.results[0];
								emitParallelUpdate();
							}
						} : undefined,
						makeDetails("parallel"),
					);
					if (update) { allResults[index] = result; emitParallelUpdate(); }
					return result;
					} catch (error) {
						const result: SingleResult = { agent: t.agent, agentSource: agents.find((a) => a.name === t.agent)?.source ?? "unknown", task: t.task, exitCode: 1, messages: [], stderr: String(error), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 } };
						if (update) { allResults[index] = result; emitParallelUpdate(); }
						return result;
					}
				}));

				const successCount = results.filter((r) => !isFailedResult(r)).length;
				const summaries = results.map((r) => {
					const output = truncateParallelOutput(getResultOutput(r));
					const status = r.status ?? (isFailedResult(r) ? "failed" : "completed");
					return `### [${r.agent}] ${status}\n\n${output}`;
				});
				return {
					content: [
						{
							type: "text",
							text: `Parallel: ${successCount}/${results.length} succeeded\n\n${summaries.join("\n\n---\n\n")}`,
						},
					],
					details: makeDetails("parallel")(results),
				};
			}

			if (params.agent && params.task) {
				const result = await runScheduled(
					dispatchDefaults,
					params.agent,
					params.task,
					params.cwd,
					undefined,
					update,
					makeDetails("single"),
				);
				const isError = isFailedResult(result);
				if (isError) {
					const errorMsg = getResultOutput(result);
					return {
						content: [{ type: "text", text: `Agent ${result.status ?? "failed"}: ${errorMsg}` }],
						details: makeDetails("single")([result]),
						isError: true,
					};
				}
				return {
					content: [{ type: "text", text: getFinalOutput(result.messages) || "(no output)" }],
					details: makeDetails("single")([result]),
				};
			}

			const available = agents.map((a) => `${a.name} (${a.source})`).join(", ") || "none";
			return {
				content: [{ type: "text", text: `Invalid parameters. Available agents: ${available}` }],
				details: makeDetails("single")([]),
			};
			};
			const running = dispatch();
			const deliver = () => { void running.then((result) => {
				if (owner.isClosed || scheduler !== owner) return;
				const outcomes = result.details.results.map(r => r.status ?? (isFailedResult(r) ? "failed" : "completed"));
				const state = outcomes.includes("failed") ? "failed" : outcomes.includes("timeout") ? "timeout" : outcomes.includes("cancelled") ? "cancelled" : result.isError ? "failed" : "completed";
				const text = result.content.map((part) => part.type === "text" ? part.text : "").join("\n");
				outbox.push(`Background subagent ${id} ${state}:\n\n${text}`);
				flush(ctx);
			}).catch((error) => {
				if (owner.isClosed || scheduler !== owner) return;
				outbox.push(`Background subagent ${id} failed: ${String(error)}`);
				flush(ctx);
			}); };
			const acknowledgement = () => ({ content: [{ type: "text" as const, text: `Background subagent ${id} started (${params.task ?? (hasChain ? "chain" : "parallel")}). Workers: ${history.list().filter(row => row.dispatchId === id && isLiveAgent(row)).map(row => `${row.role}=${row.id} (${row.status})`).join(", ") || "none currently live"}. Yield; its outcome will arrive automatically. Use /agents to inspect worker IDs, including later chain steps; steer only a ready running worker.` }], details: makeDetails(hasChain ? "chain" : hasTasks ? "parallel" : "single")([]) });
			if (background) { deliver(); return acknowledgement(); }
			if (ctx.mode !== "tui") {
				try { return await running; } finally { signal?.removeEventListener("abort", abortFromCaller); }
			}
			let resolveHandoff!: (value: ReturnType<typeof acknowledgement>) => void;
			const handoffPromise = new Promise<ReturnType<typeof acknowledgement>>((resolve) => { resolveHandoff = resolve; });
			let settled = false;
			const transfer = () => {
				if (settled || detached || owner.isClosed || scheduler !== owner || signal?.aborted) return false;
				detached = true;
				signal?.removeEventListener("abort", abortFromCaller);
				deliver();
				foregroundCalls.delete(toolCallId);
				refreshCall(toolCallId);
				resolveHandoff(acknowledgement());
				return true;
			};
			foreground.set(id, transfer);
			foregroundCalls.add(toolCallId);
			refreshCall(toolCallId);
			try {
				return await Promise.race([running.then((result) => { settled = true; return result; }), handoffPromise]);
			} finally {
				foreground.delete(id);
				foregroundCalls.delete(toolCallId);
				refreshCall(toolCallId);
				callInvalidators.delete(toolCallId);
				signal?.removeEventListener("abort", abortFromCaller);
			}
		},

		renderCall(args, theme, context) {
			callInvalidators.set(context.toolCallId, context.invalidate);
			const renderText = (text: string) => {
				if (!foregroundCalls.has(context.toolCallId)) return new Text(text, 0, 0);
				const split = text.indexOf("\n");
				const title = split < 0 ? text : text.slice(0, split);
				const preview = new Text(split < 0 ? "" : text.slice(split + 1), 0, 0);
				return {
					invalidate() { preview.invalidate(); },
					render(width: number) {
						width = Math.max(1, Math.floor(width));
						const right = theme.fg("accent", theme.bold("[Ctrl+B]")) + theme.fg("muted", " Send to background");
						const lw = visibleWidth(title), rw = visibleWidth(right);
						const heading = lw + 1 + rw <= width
							? [title + " ".repeat(width - lw - rw) + right]
							: [...new Text(title, 0, 0).render(width), " ".repeat(Math.max(0, width - Math.min(rw, width))) + truncateToWidth(right, width, "")];
						return [...heading, ...preview.render(width)];
					},
				};
			};
			const scope: AgentScope = args.agentScope ?? "user";
			if (args.chain && args.chain.length > 0) {
				let text =
					theme.fg("toolTitle", theme.bold("subagent ")) +
					theme.fg("accent", `chain (${args.chain.length} steps)`) +
					theme.fg("muted", ` [${scope}]`);
				for (let i = 0; i < Math.min(args.chain.length, 3); i++) {
					const step = args.chain[i];
					// Clean up {previous} placeholder for display
					const cleanTask = step.task.replace(/\{previous\}/g, "").trim();
					const preview = cleanTask.length > 40 ? `${cleanTask.slice(0, 40)}...` : cleanTask;
					text +=
						"\n  " +
						theme.fg("muted", `${i + 1}.`) +
						" " +
						theme.fg("accent", step.agent) +
						theme.fg("dim", ` ${preview}`);
				}
				if (args.chain.length > 3) text += `\n  ${theme.fg("muted", `... +${args.chain.length - 3} more`)}`;
				return renderText(text);
			}
			if (args.tasks && args.tasks.length > 0) {
				let text =
					theme.fg("toolTitle", theme.bold("subagent ")) +
					theme.fg("accent", `parallel (${args.tasks.length} tasks)`) +
					theme.fg("muted", ` [${scope}]`);
				for (const t of args.tasks.slice(0, 3)) {
					const preview = t.task.length > 40 ? `${t.task.slice(0, 40)}...` : t.task;
					text += `\n  ${theme.fg("accent", t.agent)}${theme.fg("dim", ` ${preview}`)}`;
				}
				if (args.tasks.length > 3) text += `\n  ${theme.fg("muted", `... +${args.tasks.length - 3} more`)}`;
				return renderText(text);
			}
			const agentName = args.agent || "...";
			const preview = args.task ? (args.task.length > 60 ? `${args.task.slice(0, 60)}...` : args.task) : "...";
			let text =
				theme.fg("toolTitle", theme.bold("subagent ")) +
				theme.fg("accent", agentName) +
				theme.fg("muted", ` [${scope}]`);
			text += `\n  ${theme.fg("dim", preview)}`;
			return renderText(text);
		},

		renderResult(result, { expanded }, theme, _context) {
			if (!foregroundCalls.has(_context.toolCallId)) callInvalidators.delete(_context.toolCallId);
			const details = result.details as SubagentDetails | undefined;
			if (!details || details.results.length === 0) {
				const text = result.content[0];
				return new Text(text?.type === "text" ? text.text : "(no output)", 0, 0);
			}

			const mdTheme = getMarkdownTheme();

			const renderDisplayItems = (items: DisplayItem[], limit?: number) => {
				const toShow = limit ? items.slice(-limit) : items;
				const skipped = limit && items.length > limit ? items.length - limit : 0;
				let text = "";
				if (skipped > 0) text += theme.fg("muted", `... ${skipped} earlier items\n`);
				for (const item of toShow) {
					if (item.type === "text") {
						const preview = expanded ? item.text : item.text.split("\n").slice(0, 3).join("\n");
						text += `${theme.fg("toolOutput", preview)}\n`;
					} else {
						text += `${theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme))}\n`;
					}
				}
				return text.trimEnd();
			};

			if (details.mode === "single" && details.results.length === 1) {
				const r = details.results[0];
				const isError = r.exitCode !== -1 && isFailedResult(r);
				const icon = r.exitCode === -1 ? theme.fg("warning", "⏳") : isError ? theme.fg("error", "✗") : theme.fg("success", "✓");
				const displayItems = getDisplayItems(r.messages);
				const finalOutput = getFinalOutput(r.messages);

				if (expanded) {
					const container = new Container();
					let header = `${icon} ${theme.fg("toolTitle", theme.bold(r.agent))}${theme.fg("muted", ` (${r.agentSource})`)}`;
					if (isError && r.stopReason) header += ` ${theme.fg("error", `[${r.stopReason}]`)}`;
					container.addChild(new Text(header, 0, 0));
					if (isError && r.errorMessage)
						container.addChild(new Text(theme.fg("error", `Error: ${r.errorMessage}`), 0, 0));
					container.addChild(new Spacer(1));
					container.addChild(new Text(theme.fg("muted", "─── Task ───"), 0, 0));
					container.addChild(new Text(theme.fg("dim", r.task), 0, 0));
					container.addChild(new Spacer(1));
					container.addChild(new Text(theme.fg("muted", "─── Output ───"), 0, 0));
					if (displayItems.length === 0 && !finalOutput) {
						container.addChild(new Text(theme.fg("muted", "(no output)"), 0, 0));
					} else {
						for (const item of displayItems) {
							if (item.type === "toolCall")
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
						}
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}
					}
					const usageStr = formatUsageStats(r.usage, r.model, r.profile);
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("dim", usageStr), 0, 0));
					}
					return container;
				}

				let text = `${icon} ${theme.fg("toolTitle", theme.bold(r.agent))}${theme.fg("muted", ` (${r.agentSource})`)}`;
				if (isError && r.stopReason) text += ` ${theme.fg("error", `[${r.stopReason}]`)}`;
				if (isError && r.errorMessage) text += `\n${theme.fg("error", `Error: ${r.errorMessage}`)}`;
				else if (displayItems.length === 0) text += `\n${theme.fg("muted", "(no output)")}`;
				else {
					text += `\n${renderDisplayItems(displayItems, COLLAPSED_ITEM_COUNT)}`;
					if (displayItems.length > COLLAPSED_ITEM_COUNT) text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				}
				const usageStr = formatUsageStats(r.usage, r.model, r.profile);
				if (usageStr) text += `\n${theme.fg("dim", usageStr)}`;
				return new Text(text, 0, 0);
			}

			const aggregateUsage = (results: SingleResult[]) => {
				const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 };
				for (const r of results) {
					total.input += r.usage.input;
					total.output += r.usage.output;
					total.cacheRead += r.usage.cacheRead;
					total.cacheWrite += r.usage.cacheWrite;
					total.cost += r.usage.cost;
					total.turns += r.usage.turns;
				}
				return total;
			};

			if (details.mode === "chain") {
				const successCount = details.results.filter((r) => r.exitCode === 0).length;
				const running = details.results.some((r) => r.exitCode === -1);
				const icon = running ? theme.fg("warning", "⏳") : successCount === details.results.length ? theme.fg("success", "✓") : theme.fg("error", "✗");

				if (expanded) {
					const container = new Container();
					container.addChild(
						new Text(
							icon +
								" " +
								theme.fg("toolTitle", theme.bold("chain ")) +
								theme.fg("accent", `${successCount}/${details.results.length} steps`),
							0,
							0,
						),
					);

					for (const r of details.results) {
						const rIcon = r.exitCode === -1 ? theme.fg("warning", "⏳") : r.exitCode === 0 ? theme.fg("success", "✓") : theme.fg("error", "✗");
						const displayItems = getDisplayItems(r.messages);
						const finalOutput = getFinalOutput(r.messages);

						container.addChild(new Spacer(1));
						container.addChild(
							new Text(
								`${theme.fg("muted", `─── Step ${r.step}: `) + theme.fg("accent", r.agent)} ${rIcon}`,
								0,
								0,
							),
						);
						container.addChild(new Text(theme.fg("muted", "Task: ") + theme.fg("dim", r.task), 0, 0));

						// Show tool calls
						for (const item of displayItems) {
							if (item.type === "toolCall") {
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
							}
						}

						// Show final output as markdown
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}

						const stepUsage = formatUsageStats(r.usage, r.model, r.profile);
						if (stepUsage) container.addChild(new Text(theme.fg("dim", stepUsage), 0, 0));
					}

					const usageStr = formatUsageStats(aggregateUsage(details.results));
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("dim", `Total: ${usageStr}`), 0, 0));
					}
					return container;
				}

				// Collapsed view
				let text =
					icon +
					" " +
					theme.fg("toolTitle", theme.bold("chain ")) +
					theme.fg("accent", `${successCount}/${details.results.length} steps`);
				for (const r of details.results) {
					const rIcon = r.exitCode === -1 ? theme.fg("warning", "⏳") : r.exitCode === 0 ? theme.fg("success", "✓") : theme.fg("error", "✗");
					const displayItems = getDisplayItems(r.messages);
					text += `\n\n${theme.fg("muted", `─── Step ${r.step}: `)}${theme.fg("accent", r.agent)} ${rIcon}`;
					if (displayItems.length === 0) text += `\n${theme.fg("muted", "(no output)")}`;
					else text += `\n${renderDisplayItems(displayItems, 5)}`;
				}
				const usageStr = formatUsageStats(aggregateUsage(details.results));
				if (usageStr) text += `\n\n${theme.fg("dim", `Total: ${usageStr}`)}`;
				text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				return new Text(text, 0, 0);
			}

			if (details.mode === "parallel") {
				const running = details.results.filter((r) => r.exitCode === -1).length;
				const successCount = details.results.filter((r) => r.exitCode !== -1 && !isFailedResult(r)).length;
				const failCount = details.results.filter((r) => r.exitCode !== -1 && isFailedResult(r)).length;
				const isRunning = running > 0;
				const icon = isRunning
					? theme.fg("warning", "⏳")
					: failCount > 0
						? theme.fg("warning", "◐")
						: theme.fg("success", "✓");
				const status = isRunning
					? `${successCount + failCount}/${details.results.length} done, ${running} running`
					: `${successCount}/${details.results.length} tasks`;

				if (expanded && !isRunning) {
					const container = new Container();
					container.addChild(
						new Text(
							`${icon} ${theme.fg("toolTitle", theme.bold("parallel "))}${theme.fg("accent", status)}`,
							0,
							0,
						),
					);

					for (const r of details.results) {
						const rIcon = isFailedResult(r) ? theme.fg("error", "✗") : theme.fg("success", "✓");
						const displayItems = getDisplayItems(r.messages);
						const finalOutput = getFinalOutput(r.messages);

						container.addChild(new Spacer(1));
						container.addChild(
							new Text(`${theme.fg("muted", "─── ") + theme.fg("accent", r.agent)} ${rIcon}`, 0, 0),
						);
						container.addChild(new Text(theme.fg("muted", "Task: ") + theme.fg("dim", r.task), 0, 0));

						// Show tool calls
						for (const item of displayItems) {
							if (item.type === "toolCall") {
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
							}
						}

						// Show final output as markdown
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}

						const taskUsage = formatUsageStats(r.usage, r.model, r.profile);
						if (taskUsage) container.addChild(new Text(theme.fg("dim", taskUsage), 0, 0));
					}

					const usageStr = formatUsageStats(aggregateUsage(details.results));
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("dim", `Total: ${usageStr}`), 0, 0));
					}
					return container;
				}

				// Collapsed view (or still running)
				let text = `${icon} ${theme.fg("toolTitle", theme.bold("parallel "))}${theme.fg("accent", status)}`;
				for (const r of details.results) {
					const rIcon =
						r.exitCode === -1
							? theme.fg("warning", "⏳")
							: isFailedResult(r)
								? theme.fg("error", "✗")
								: theme.fg("success", "✓");
					const displayItems = getDisplayItems(r.messages);
					text += `\n\n${theme.fg("muted", "─── ")}${theme.fg("accent", r.agent)} ${rIcon}`;
					if (displayItems.length === 0)
						text += `\n${theme.fg("muted", r.exitCode === -1 ? "(running...)" : "(no output)")}`;
					else text += `\n${renderDisplayItems(displayItems, 5)}`;
				}
				if (!isRunning) {
					const usageStr = formatUsageStats(aggregateUsage(details.results));
					if (usageStr) text += `\n\n${theme.fg("dim", `Total: ${usageStr}`)}`;
				}
				if (!expanded) text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				return new Text(text, 0, 0);
			}

			const text = result.content[0];
			return new Text(text?.type === "text" ? text.text : "(no output)", 0, 0);
		},
	});
}
