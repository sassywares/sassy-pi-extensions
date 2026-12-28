import { describe, expect, test } from "bun:test";
import { JobScheduler } from "../extensions/subagent/jobs.ts";

function deferred() {
	let resolve!: () => void;
	const promise = new Promise<void>((r) => { resolve = r; });
	return { promise, resolve };
}

describe("session subagent admission", () => {
	test("shares a limit and admits queued work in order", async () => {
		const scheduler = new JobScheduler(2);
		const gates = [deferred(), deferred(), deferred()];
		const started: number[] = [];
		const jobs = gates.map((gate, i) => scheduler.run(async () => { started.push(i); await gate.promise; }));
		await Promise.resolve();
		expect(started).toEqual([0, 1]);
		expect(scheduler.pending).toBe(1);
		gates[0].resolve();
		await jobs[0];
		await Promise.resolve();
		expect(started).toEqual([0, 1, 2]);
		gates[1].resolve(); gates[2].resolve();
		await Promise.all(jobs);
		expect(scheduler.active).toBe(0);
	});

	test("pause holds queued work and shutdown aborts running and queued work", async () => {
		const scheduler = new JobScheduler(1);
		const gate = deferred();
		let signal: AbortSignal | undefined;
		const first = scheduler.run(async (s) => { signal = s; await gate.promise; });
		await Promise.resolve();
		scheduler.setPaused(true);
		let started = false;
		const second = scheduler.run(async () => { started = true; });
		const outcome = second.then(() => null, (error: Error) => error);
		gate.resolve();
		await first;
		expect(started).toBe(false);
		scheduler.shutdown();
		expect((await outcome)?.message).toContain("closed");
		expect(signal?.aborted).toBe(true);
		scheduler.setPaused(false);
		expect(started).toBe(false);
		await expect(scheduler.run(async () => {})).rejects.toThrow("closed");
	});

	test("resume admits paused work in FIFO order", async () => {
		const scheduler = new JobScheduler(1);
		scheduler.setPaused(true);
		const started: number[] = [];
		const jobs = [0, 1].map((i) => scheduler.run(async () => { started.push(i); }));
		expect(scheduler.pending).toBe(2);
		expect(scheduler.active).toBe(0);
		scheduler.setPaused(false);
		await Promise.all(jobs);
		expect(started).toEqual([0, 1]);
		expect(scheduler.pending).toBe(0);
	});

	test("shutdown signals running work and rejects queued work", async () => {
		const scheduler = new JobScheduler(1);
		const gate = deferred();
		let signal!: AbortSignal;
		const first = scheduler.run(async (s) => { signal = s; await gate.promise; });
		await Promise.resolve();
		const second = scheduler.run(async () => {});
		const outcome = second.then(() => null, (error: Error) => error);
		scheduler.shutdown();
		expect(signal.aborted).toBe(true);
		expect(scheduler.isClosed).toBe(true);
		expect(scheduler.pending).toBe(0);
		expect(scheduler.active).toBe(1);
		expect((await outcome)?.message).toContain("closed");
		gate.resolve();
		await first;
		expect(scheduler.active).toBe(0);
	});

	test("caller cancellation removes paused work immediately", async () => {
		const scheduler = new JobScheduler(1);
		scheduler.setPaused(true);
		const controller = new AbortController();
		let started = false;
		const job = scheduler.run(async () => { started = true; }, controller.signal);
		controller.abort();
		await expect(job).rejects.toThrow("aborted");
		expect(scheduler.pending).toBe(0);
		scheduler.setPaused(false);
		expect(started).toBe(false);
	});

	test("pause between admission and execution holds the job", async () => {
		const scheduler = new JobScheduler(1);
		let started = false;
		const job = scheduler.run(async () => { started = true; });
		scheduler.setPaused(true);
		await Promise.resolve();
		expect(started).toBe(false);
		expect(scheduler.pending).toBe(1);
		scheduler.setPaused(false);
		await job;
		expect(started).toBe(true);
	});

	test("pause during prompt preparation holds spawn until resume and abort prevents it", async () => {
		const scheduler = new JobScheduler(1);
		const prompt = deferred();
		let spawned = false;
		const job = scheduler.run(async (signal) => {
			await prompt.promise;
			await scheduler.whenResumed(signal, () => { spawned = true; });
		});
		await Promise.resolve();
		scheduler.setPaused(true);
		prompt.resolve();
		await Promise.resolve();
		expect(spawned).toBe(false);
		expect(scheduler.active).toBe(1);
		scheduler.setPaused(false);
		await job;
		expect(spawned).toBe(true);

		const controller = new AbortController();
		scheduler.setPaused(true);
		spawned = false;
		const waiting = scheduler.whenResumed(controller.signal, () => { spawned = true; });
		controller.abort();
		await expect(waiting).rejects.toThrow("aborted");
		scheduler.setPaused(false);
		expect(spawned).toBe(false);
	});

	test("shutdown before an admitted callback runs prevents its start", async () => {
		const scheduler = new JobScheduler(1);
		let started = false;
		const job = scheduler.run(async () => { started = true; });
		scheduler.shutdown();
		await expect(job).rejects.toThrow("closed");
		expect(started).toBe(false);
		expect(scheduler.active).toBe(0);
	});
});
