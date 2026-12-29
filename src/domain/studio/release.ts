import { sourceOf } from "./composition";
import type { Assembly } from "./assemble";
import type { Book } from "./format";

export type IndexEntry = {
  id: string; name: string; created: string; parent?: string;
  merge?: import("./merge/review").ReviewNote;
  variables: number; systems: number; links: number; unit: string;
};
export type Release = IndexEntry & { book: Book };

export async function releaseId(book: Book) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sourceOf(book)));
  return "fs_" + [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, "0")).join("");
}
export async function snapshot(a: Assembly, parent?: string): Promise<Release> {
  const id = await releaseId(a.book);
  return {
    id, name: a.root.name, created: new Date().toISOString(), ...(parent && parent !== id ? { parent } : {}),
    variables: a.variables.size, systems: a.scopes.size, links: a.wires.length, unit: a.book.time.unit, book: a.book
  };
}
export function summary({ book: _book, ...info }: Release): IndexEntry { return info; }

export type StudyInfo = {
  id: string; release: string; created: string; engine: string;
  candidates: number; trials: number; selected: number; confirmed: boolean; safe: boolean; improved: boolean;
  choice?:string; exercise?:string;
  schedules?: {orders:number;reference?:number;passes:number;gains:number;regressions:number;uncertain:number;overlap:number};
  challenge?: {simulations:number; rounds:number; generated:number; status:string; families:number};
  coverage?: { design:number; reserved:number; reused:number; seenInDesign:number;
    traces?:{ reused:number; seenInDesign:number } };
};
export type StudyRecord = StudyInfo & { study: import("./study").Study };
export function studyInfo({ study: _study, ...info }: StudyRecord): StudyInfo { return info; }
