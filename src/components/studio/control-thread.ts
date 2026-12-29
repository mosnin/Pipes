import type { Task } from "./control-worker";
import {calculation,type Computation} from "./calculation";

// Share the program, never the model, input or cancellation lifetime.
// Each worker must acknowledge its imports before it gets a book.
export type ControlWorker<T>=Computation<T>;
export function controlWorker<T>(){
  return calculation<T>(()=>new Worker(new URL("./control-worker.ts",import.meta.url),{type:"module"}));
}
export function sendControl<T>(worker: ControlWorker<T>, data: Task){
  worker.start(data);
}
