import type { Task } from "./control-worker";

// The six analyses reuse a cached program. Keep each model, its state and
// its cancellation lifetime inside a dedicated Worker.
export function controlWorker(){
  return new Worker(new URL("./control-worker.ts",import.meta.url),{type:"module"});
}

export function sendControl(worker: Worker, data: Task){
  worker.postMessage(data);
}
