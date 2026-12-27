import { within } from "../format";
import { conditions, describePoint, monitor, type Tape, type Trace } from "./monitor";
import { explain } from "./witness";
import type { Program } from "./resolve";

export function review(tape:Tape) {
  const first = describePoint(tape.root,0);
  const triggers = conditions(tape);
  const inactive = triggers.filter((r)=>r.activated===0);
  const status = first.state !== "pass" ? first.state : inactive.length ? "untested" as const : "pass" as const;
  const path = explain(tape);
  const critical = path.at(-1);
  return {
    path:tape.program.path, status, result:first, activated:triggers.reduce((s,r)=>s+r.activated,0),
    failures:triggers.reduce((s,r)=>s+r.failed,0), unanswered:triggers.reduce((s,r)=>s+r.open+r.pending,0),
    inactive:inactive.map((c)=>c.id), counts:triggers.map((r)=>r.activated),
    ...(critical?.path ? { critical:critical.tick, signal:critical.path } : {})
  };
}
export type TimingSummary = ReturnType<typeof review>;

export function verifyTime(programs:Program[] | undefined, run:{times:ArrayLike<number>; dt:number; series:Trace["series"]}) {
  return programs?.map((program) => review(monitor(program,{...run,start:run.times[0]},run.times.length-1))) ?? [];
}
export const inComponent = (rows: TimingSummary[] | undefined, path:string) => (rows ?? []).filter((s)=>within(s.path,path));

// Trials index into the ordered model requirements. Preserve only the
// discrete status and critical clock for each run, never duplicate paths.
// Preserve failed strict boundaries across JSON transport, where -0 is
// otherwise silently encoded as +0. Null is the unbounded side.
export type Bound = number | "-0" | null;
const bound = (x:number|null): Bound => Object.is(x,-0) ? "-0" : x;
export type TimingRecord = [status:TimingSummary["status"], tick:number|null, activated:number, failures:number, low:Bound, high:Bound, inactive:number, counts:number[]];
export function timingRecord(s:TimingSummary): TimingRecord {
  return [s.status,s.critical ?? null,s.activated,s.failures,bound(s.result.low),bound(s.result.high),s.inactive.length,s.counts];
}
export const missedTiming = (row: { timing?:TimingRecord[] }) =>
  row.timing?.filter(([s])=>s!=="pass").length ?? 0;

type Observed = { candidate:number; phase:string; scenario:number; timing?:TimingRecord[] };

/** A change can appear to fix a response by suppressing its trigger.
 * Compare the same phase, clock and condition at the same occurrence. */
export function reducedExposure(trials: Observed[], selected: number) {
  const changed: {phase:string; scenario:number; contract:number; condition:number; before:number; after:number}[] = [];
  if (!selected) return changed;
  const key = (r:Observed) => r.phase + "/" + r.scenario;
  const original = new Map(trials.filter((r)=>!r.candidate && r.timing).map((r)=>[key(r),r.timing!]));
  for (const row of trials) if (row.candidate===selected && row.timing) {
    const base = original.get(key(row));
    if (!base) continue;
    row.timing.forEach((rule,i)=>rule[7].forEach((after,k)=>{
      const before=base[i]?.[7][k];
      if (before > after && changed.length < 128) changed.push({phase:row.phase,scenario:row.scenario,contract:i,condition:k,before,after});
    }));
  }
  return changed;
}
