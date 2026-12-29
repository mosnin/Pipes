import { assemble } from "@/domain/studio/assemble";
import type { Book, Joint } from "@/domain/studio/format";
import type { Pins } from "@/domain/studio/joint/model";
import { pin, propose, restore, type File } from "@/domain/studio/joint/record";
import { compare, type Comparison } from "@/domain/studio/joint/replay";
import { commands, study, projection, type Study, type Pair } from "@/domain/studio/joint/study";
import type { Polygon } from "@/domain/studio/joint/project";

export type Query =
  | { kind: "solve"; design?: Joint; pins?: Pins; pair?: Pair }
  | { kind: "restore"; text: string }
  | { kind: "save"; file: File; save: "design" | "allocation" }
  | { kind: "trace"; file: File; row: string };
export type Ready = { file: File; result: Study; pair?: Pair; chart?: Polygon; command?: ReturnType<typeof commands>; note?: string; trace?: Comparison };
export type Answer = { kind: "ready"; data: Ready } | { kind: "save"; book: Book } | { kind: "issue"; message: string };
const reply = (response: Answer) => self.postMessage(response);

export const receive = async ({ data }: { data: { book: Book; query: Query } }) => {
  const { book, query } = data;
  try {
    const a = assemble(book);
    if (query.kind === "save") {
      const next = await propose(a, { ...query.file, save: query.save });
      return reply({ kind: "save", book: next.book });
    }
    const load = async (): Promise<Ready> => {
      if (query.kind === "restore") return restore(a, query.text);
      const params = query.kind === "trace" ? query.file : query;
      const result = study(a, params.design, params.pins);
      const file = await pin(a, result);
      if (query.kind === "trace") {
        if (file.expected !== query.file.expected) throw Error("This study changed. Refresh the plan.");
        return { result, file, trace: compare(a, result, query.row) };
      }
      return { result, file };
    };
    const data = await load();
    const { result, file } = data;
    data.command = commands(result);
    const paths = file.design.controls.map(v => v.path);
    if (query.kind !== "trace" && paths.length > 1) {
      const pair = query.kind === "solve" && query.pair?.every(id => paths.includes(id))
        ? query.pair : [paths[0], paths[1]] as const;
      data.pair = pair;
      // The plot shows the two selected axes free, with any other pins held
      // fixed. The proposed point and certificate respect every pin.
      try {
        const rest = Object.fromEntries(Object.entries(file.pins).filter(([k]) => !pair.includes(k)));
        const reference = Object.keys(rest).length === Object.keys(file.pins).length
          ? result : study(a, file.design, rest);
        if (reference.best) data.chart = projection(reference, pair);
        else data.note = "No pair satisfies the remaining requirements.";
      } catch (error) {
        data.note = error instanceof Error ? error.message : "Could not project this pair.";
      }
    }
    reply({ kind: "ready", data });
  } catch (error) {
    reply({ kind: "issue", message: error instanceof Error ? error.message : "Could not analyze the allocation." });
  }
};
