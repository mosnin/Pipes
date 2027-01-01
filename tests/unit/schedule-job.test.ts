// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { example } from "@/domain/studio/examples";
import { startingOrders } from "@/domain/studio/schedules/seed";
import { study } from "@/domain/studio/study";
import { scheduleJob, type ScheduleAnswer } from "@/components/studio/schedule-job";
import { ready, type Computation } from "@/components/studio/calculation";

const a = assemble(example("shifts"));
const request = { book: a.book, spec: startingOrders(a) };
const progress = { index: 1, total: 64, phase: "validation" as const };
const event = (data: ScheduleAnswer) => ({ data } as MessageEvent<ScheduleAnswer>);
function setup() {
  const worker: Computation<ScheduleAnswer> = { start: vi.fn(), postMessage: vi.fn(), terminate: vi.fn() };
  const show = vi.fn();
  return { worker, show, ...scheduleJob(request, show, worker) };
}

describe("isolated schedule studies", () => {
  it("releases a stopped study exactly once and ignores delayed messages", async () => {
    const run = setup();
    expect(run.worker.start).toHaveBeenCalledWith(request);
    run.worker.onmessage!(event({ progress }));
    run.cancel();
    run.cancel();
    run.worker.onmessage!(event({ progress }));
    run.worker.onerror!("late worker failure");
    expect(run.worker.terminate).toHaveBeenCalledTimes(1);
    expect(run.show).toHaveBeenCalledTimes(1);
    await expect(run.result).resolves.toBeNull();
  });

  it("surfaces an error and releases the accepted calculation", async () => {
    const run = setup();
    run.worker.onmessage!(event({ error: "No valid order" }));
    await expect(run.result).rejects.toThrow("No valid order");
    expect(run.worker.terminate).toHaveBeenCalledTimes(1);
    const failed = setup();
    failed.worker.onerror!("Unavailable");
    await expect(failed.result).rejects.toThrow("Unavailable");
    expect(failed.worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("reproduces the synchronous experiment across the worker message boundary", async () => {
    const messages: (string | ScheduleAnswer)[] = [];
    const target = {
      postMessage: (v: string | ScheduleAnswer) => messages.push(structuredClone(v)),
      onmessage: undefined as unknown as (m: { data: typeof request }) => void
    };
    vi.stubGlobal("self", target);
    try {
      await import("@/components/studio/schedule-worker");
      expect(messages.shift()).toBe(ready);
      target.onmessage({ data: structuredClone(request) });
      expect(messages[0]).toMatchObject({ progress: { index: 0 } });
      const expected = study(a, request.spec);
      const run = setup();
      for (const data of messages) run.worker.onmessage!(event(data as ScheduleAnswer));
      expect(run.show).toHaveBeenCalled();
      expect(run.worker.terminate).toHaveBeenCalledTimes(1);
      await expect(run.result).resolves.toEqual(expected);
    } finally { vi.unstubAllGlobals(); }
  }, 60000);
});
