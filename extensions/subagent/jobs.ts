/** Session-owned admission queue for subagent processes. */
export class JobScheduler {
	private running = 0;
	private paused = false;
	private readonly queue: Array<() => void> = [];
	private readonly resumeWaiters = new Set<() => void>();
	private readonly controller = new AbortController();

	constructor(readonly concurrency: number) {
		if (!Number.isInteger(concurrency) || concurrency < 1) throw new RangeError("concurrency must be a positive integer");
	}

	get signal(): AbortSignal { return this.controller.signal; }
	get active(): number { return this.running; }
	get pending(): number { return this.queue.length; }
	get isClosed(): boolean { return this.controller.signal.aborted; }

	setPaused(paused: boolean): void {
		this.paused = paused;
		if (!paused) for (const resume of this.resumeWaiters) resume();
		this.drain();
	}

	/** Run spawn synchronously with the pause check, retaining the admitted slot. */
	whenResumed<T>(signal: AbortSignal, work: () => T): Promise<T> {
		return new Promise<T>((resolve, reject) => {
			const abort = () => {
				this.resumeWaiters.delete(resume);
				reject(new Error("Subagent was aborted"));
			};
			const resume = () => {
				if (signal.aborted) return abort();
				if (this.paused) { this.resumeWaiters.add(resume); return; }
				this.resumeWaiters.delete(resume);
				signal.removeEventListener("abort", abort);
				try { resolve(work()); } catch (error) { reject(error); }
			};
			signal.addEventListener("abort", abort, { once: true });
			resume();
		});
	}

	async run<T>(work: (signal: AbortSignal) => Promise<T>, callerSignal?: AbortSignal): Promise<T> {
		const signal = callerSignal ? AbortSignal.any([this.controller.signal, callerSignal]) : this.controller.signal;
		const aborted = () => new Error(this.isClosed ? "Subagent session is closed" : "Subagent was aborted");
		if (signal.aborted) throw aborted();
		return new Promise<T>((resolve, reject) => {
			const abort = () => {
				const index = this.queue.indexOf(start);
				if (index !== -1) this.queue.splice(index, 1);
				reject(aborted());
			};
			const start = () => {
				this.running++;
				queueMicrotask(() => {
					if (signal.aborted || this.paused) {
						this.running--;
						if (!signal.aborted) this.queue.unshift(start);
						this.drain();
						return;
					}
					signal.removeEventListener("abort", abort);
					(async () => {
						try { return await work(signal); }
						finally { this.running--; this.drain(); }
					})().then(resolve, reject);
				});
			};
			signal.addEventListener("abort", abort, { once: true });
			this.queue.push(start);
			this.drain();
		});
	}

	shutdown(): void {
		this.controller.abort();
	}

	private drain(): void {
		while (!this.isClosed && !this.paused && this.running < this.concurrency && this.queue.length) {
			this.queue.shift()!();
		}
	}
}
