import { assemble } from "@/domain/studio/assemble";
import { review } from "@/domain/studio/adjoint/review";
import type { Request } from "@/domain/studio/adjoint/selection";
import type { Book } from "@/domain/studio/format";
import { ready } from "../calculation";

export type Input = { book: Book; request: Request };
export type Answer = Awaited<ReturnType<typeof review>> | { error: string };

self.onmessage = async ({ data }: MessageEvent<Input>) => {
  try {
    self.postMessage(await review(assemble(data.book),data.request) satisfies Answer);
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "Check the system and measurement." } satisfies Answer);
  }
};
self.postMessage(ready);
