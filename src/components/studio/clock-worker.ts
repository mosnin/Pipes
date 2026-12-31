import { assemble } from "@/domain/studio/assemble";
import { reviewClock, type ClockResult } from "@/domain/studio/clock/record";
import type { Placement } from "@/domain/studio/clock/install";
import type { ScaleInput } from "@/domain/studio/clock/scale";
import type { Book } from "@/domain/studio/format";
import { ready } from "./calculation";

export type Request = { parent: Book; source: Book; terms: ScaleInput; where: Placement };
export type Answer = { result: ClockResult } | { error: string };

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const { parent, source, terms, where } = data;
    const result = await reviewClock(assemble(source), terms, { a: assemble(parent), where }, true);
    self.postMessage({ result } satisfies Answer);
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "Check the simulation clocks." } satisfies Answer);
  }
};
self.postMessage(ready);
