import type { ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { AgentConfig, ResolvedModel } from "./agents.ts";

type Launch = { extension: string; provider: string; context: string; release(): void };
type Reply = Launch | { error: string };
type Invocation = { env: NodeJS.ProcessEnv } & (
	| { kind: "ordinary"; args?: undefined }
	| { kind: "auto" | "pin"; args: string[] }
);

// The default profile label on an inherited result is not an explicit pin.
function selection(agent: AgentConfig, resolved: ResolvedModel) {
	if (!agent.model && !agent.profiles?.length) return { kind: "auto" as const };
	const model = resolved.model ?? "";
	const slash = model.indexOf("/");
	return { kind: "pin" as const, profile: resolved.profile, pin: {
		provider: slash < 0 ? "" : model.slice(0, slash), model: model.slice(slash + 1), thinkingLevel: resolved.thinking,
	} };
}

/** No dependency on the router. Only the owner of the selected virtual object can prepare a launch. */
export class PinkshiftChildren {
	private readonly exits = new Map<Promise<void>, number | undefined>();
	constructor(private readonly events: ExtensionAPI["events"]) {}

	spawn<T extends ChildProcess>(model: ExtensionContext["model"], cwd: string, agent: AgentConfig, resolved: ResolvedModel,
		start: (launch: Invocation) => T): T {
		const ordinary = () => {
			const env = { ...process.env };
			delete env.PINKSHIFT_DELEGATION_CONTEXT;
			return start({ kind: "ordinary", env });
		};
		if (model?.api !== "pi-virtual") return ordinary();
		const replies: Reply[] = [];
		const choice = selection(agent, resolved);
		try {
			this.events.emit("pinkshift:prepare-child", { model, cwd, selection: choice, reply: (reply: Reply) => replies.push(reply) });
			if (!replies.length) return ordinary();
			if (replies.length !== 1) throw new Error("Multiple Pinkshift routers answered the same launch");
			const launch = replies[0];
			if ("error" in launch) throw new Error(launch.error);
			const { extension, provider, context } = launch;
			if (!isAbsolute(extension) || !statSync(extension).isFile() || !/^pinkshift-child-[a-f0-9-]{36}$/.test(provider) ||
				typeof launch.release !== "function" || JSON.parse(context)?.launch?.provider !== provider) {
				throw new Error("Invalid Pinkshift child launch");
			}
			// The extension-only flag must precede an option, not the positional print prompt.
			const args = ["-e", extension, `--${provider}`, "--provider", provider, "--model", "auto"];
			if (choice.kind === "pin" && resolved.thinking) args.push("--thinking", resolved.thinking);
			const env: NodeJS.ProcessEnv = { ...process.env, PINKSHIFT_DELEGATION_CONTEXT: context };
			delete env.PI_MODEL;
			delete env.PI_REASONING_LEVEL;
			const proc = start({ kind: choice.kind, args, env });
			// Tool settlement (including cancellation) is not process exit.
			const exit = new Promise<void>(resolve => {
				proc.once("exit", () => resolve());
				proc.once("error", () => { if (!proc.pid) resolve(); });
				proc.once("close", () => resolve());
			});
			this.exits.set(exit, proc.pid);
			void exit.then(() => { this.exits.delete(exit); launch.release(); });
			return proc;
		} catch (error) {
			for (const reply of replies) if (reply && "release" in reply) reply.release();
			throw error;
		}
	}

	// Allow the scheduler's bounded process-tree cleanup to finish. A timeout
	// ends only the shutdown wait; the exit listener still owns the lease.
	async drain(timeoutMs = 15_000) {
		if (!this.exits.size) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([
				Promise.all(this.exits.keys()),
				new Promise<void>(resolve => {
					timer = setTimeout(() => {
						const pids = Array.from(this.exits.values(), pid => pid ?? "unknown");
						console.error(`Pinkshift shutdown timed out; possible orphan workers (PID: ${pids.join(", ")}). Budget leases retained until exit.`);
						resolve();
					}, timeoutMs);
				}),
			]);
		} finally { clearTimeout(timer); }
	}
}
