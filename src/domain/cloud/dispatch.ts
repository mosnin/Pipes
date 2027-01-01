import { RunError } from "@/domain/runs/engine";
import { CLOUD_LIMITS } from "./plan";

export const busy = () => new RunError("conflict", "Dispatch is busy. Retry with the same command key.");

/**
 * Let only one local writer per project compete for a durable revision. The database
 * compare-and-swap still arbitrates other instances and interrupts. This queue never
 * holds leases, credentials or results after the request finishes. A timeout drops a
 * waiting command instead of allowing a background write after returning an error.
 */
export function sequencer(maxWaiting = 2 * CLOUD_LIMITS.concurrency, waitMs = 4500) {
  type Waiter = () => void;
  const pending = new Map<string, Set<Waiter>>();
  return async function run<T>(workspaceId: string, project: string, start: () => Promise<T>): Promise<T> {
    const key = JSON.stringify([workspaceId, project]);
    const waiting = pending.get(key) ?? new Set<Waiter>();
    if (pending.has(key)) {
      if (waiting.size >= maxWaiting) throw busy();
      await new Promise<void>((resolve, reject) => {
        const resume = () => { clearTimeout(timeout); resolve(); };
        const timeout = setTimeout(() => { waiting.delete(resume); reject(busy()); }, waitMs);
        waiting.add(resume);
      });
    } else {
      pending.set(key, waiting);
    }
    try {
      return await start();
    } finally {
      const next = waiting.values().next().value;
      if (next) {
        waiting.delete(next);
        next();
      } else {
        pending.delete(key);
      }
    }
  };
}

export const schedule = sequencer();

// Randomize cross-instance retries to avoid repeatedly racing the same competing writer.
export async function stagger(attempt: number) {
  const ceiling = Math.min(160, 4 * 2 ** attempt);
  await new Promise<void>((resolve) => setTimeout(resolve, 1 + Math.floor(Math.random() * ceiling)));
}

type Request = import("./transaction").DispatchRequest;
type Result = import("./transaction").DispatchResult;
type Call = { request: Request; resolve: (result: Result) => void; reject: (error: unknown) => void; expires: ReturnType<typeof setTimeout> };

/** Collect a short burst for the same project on one server. Storage checks each identity
 * separately. Timing, caps and grouping never determine who can claim or see a task.
 */
export function combineDispatch(send: (batch: Request[]) => Promise<Result[]>, size = 8, waitMs = 4500) {
  const queues = new Map<string, Set<Call>>();
  const transmit = async (requests: Request[]) => {
    const results = await send(requests);
    if (results.length !== requests.length) throw busy();
    return results;
  };
  async function flush(key: string, queue: Set<Call>) {
    while (queue.size) {
      const calls = [...queue].slice(0, size);
      for (const item of calls) { clearTimeout(item.expires); queue.delete(item); }
      try {
        const results = await transmit(calls.map(({ request }) => request));
        calls.forEach((item, i) => item.resolve(results[i]));
      } catch (error) { calls.forEach((item) => item.reject(error)); }
    }
    queues.delete(key);
  }
  return async function enqueue(request: Request) {
    // Human stop requests race any pending work directly in the serializable database.
    if (request.cmd.op === "pause" || request.cmd.op === "cancel") return (await transmit([request]))[0];
    const key = JSON.stringify([request.workspaceId, request.project]);
    const queue = queues.get(key) ?? new Set<Call>();
    if (queue.size >= CLOUD_LIMITS.concurrency * 2) throw busy();
    return new Promise<Result>((resolve, reject) => {
      const expires = setTimeout(() => { queue.delete(item); reject(busy()); }, waitMs);
      const item = { request, resolve, reject, expires };
      queue.add(item);
      if (!queues.has(key)) {
        queues.set(key, queue);
        setTimeout(() => { void flush(key, queue); }, 2);
      }
    });
  };
}
