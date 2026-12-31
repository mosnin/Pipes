import { assemble } from "@/domain/studio/assemble";
import { tune } from "@/domain/studio/tuning/search";
import type { Request } from "@/domain/studio/tuning/bounds";
import type { Book } from "@/domain/studio/format";
import { recheck } from "@/domain/studio/tuning/replay";
import { ready } from "../calculation";

export type Input = { book: Book; request: Request; file?: File };
export type Answer = Awaited<ReturnType<typeof tune>> | { error: string };

self.onmessage = async ({ data }: MessageEvent<Input>) => {
  try {
    const system=assemble(data.book);
    const result=data.file?await recheck(system,await data.file.text()):await tune(system,data.request);
    self.postMessage(result satisfies Answer);
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "Check the system and measurement." } satisfies Answer);
  }
};
self.postMessage(ready);
