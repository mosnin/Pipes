import { assemble } from "@/domain/studio/assemble";
import { experiment, type Progress } from "@/domain/studio/study";
import { ready } from "./calculation";
import type { ScheduleAnswer, ScheduleRequest } from "./schedule-job";

const send = (message: ScheduleAnswer) => self.postMessage(message);
self.onmessage = ({ data }: MessageEvent<ScheduleRequest>) => {
  try {
    const run = experiment(assemble(data.book), data.spec);
    let last = -Infinity;
    for (;;) {
      const next = run.next();
      if (next.done) {
        send({ result: next.value });
        return;
      }
      const progress: Progress = next.value;
      const now = performance.now();
      // Avoid 128 React updates when the worker is already ahead. No
      // timer or frame acknowledgment delays the next simulation.
      if (now - last >= 100 || progress.index + 1 === progress.total) {
        send({ progress });
        last = now;
      }
    }
  } catch (error) {
    send({ error: error instanceof Error ? error.message : "The schedule comparison failed." });
  }
};
self.postMessage(ready);
