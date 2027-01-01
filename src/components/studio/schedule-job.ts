import type { Book } from "@/domain/studio/format";
import type { Progress, Study, StudyInput } from "@/domain/studio/study";
import { calculation, type Computation } from "./calculation";

export type ScheduleAnswer = { progress: Progress } | { result: Study } | { error: string };
export type ScheduleRequest = { book: Book; spec: StudyInput };

function thread() {
  return calculation<ScheduleAnswer>(() => new Worker(new URL("./schedule-worker.ts", import.meta.url), { type: "module" }));
}

// One run, one owner. A stopped study resolves without a partial result and
// late messages cannot replace a later study or the user's edited system.
export function scheduleJob(request: ScheduleRequest, progress: (value: Progress) => void,
  worker: Computation<ScheduleAnswer> = thread()) {
  let closed = false;
  let cancel: () => void = () => undefined;
  const result = new Promise<Study | null>((resolve, reject) => {
    function end(value: Study | null, error?: string) {
      if (closed) return;
      closed = true;
      worker.terminate();
      if (error !== undefined) reject(new Error(error));
      else resolve(value);
    }
    cancel = () => end(null);
    worker.onmessage = ({ data }) => {
      if (closed) return;
      if ("progress" in data) progress(data.progress);
      else if ("error" in data) end(null, data.error);
      else end(data.result);
    };
    worker.onerror = message => end(null, message);
    try { worker.start(request); }
    catch { end(null, "The schedule simulation could not start."); }
  });
  return { result, cancel };
}
