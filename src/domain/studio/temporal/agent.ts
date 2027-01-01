import { z } from "zod";
import type { Assembly } from "../assemble";
import { evaluate, type Settings, type Result } from "../evaluate";
import { address, fail, identifier } from "../format";
import { releaseId } from "../release";
import { activations, conditions, describePoint, monitor, runs, type Tape } from "./monitor";
import { review } from "./summary";
import { explain } from "./witness";
import { inspectFile, simulationInput, traceId } from "./telemetry";

const index = z.number().int().min(0).max(20000);
const options = z.strictObject({
  view:z.enum(["summary","program","rows","runs","conditions","activations","explain","samples"]).default("summary"),
  contract:address.optional(), row:identifier.optional(), tick:index.optional(), through:index.optional(),
  side:z.enum(["low","high"]).optional(), finer:z.boolean().optional(),
  expected:z.string().regex(/^ft_[0-9a-f]{64}$/).optional(), trace:z.record(z.string(),z.unknown()).optional()
});
type Args = {
  timing:unknown; settings?:Settings; exercise?:string; offset?:number; limit?:number;
};

export async function inspectTiming(a: Assembly, args:Args, recorded?:Result) {
  const parsed=options.safeParse(args.timing);
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Check timing options.");
  const q=parsed.data;
  const { view, row, contract, finer, tick, side } = q;
  if (recorded && (q.trace || q.finer!==undefined || args.settings || args.exercise))
    fail("Recorded cases own their signals, settings, events and time step.");
  if (!a.timing?.length) fail("Add a timing contract to this model.");
  if (q.trace && (args.settings || args.exercise || finer)) fail("Keep recorded signals separate from simulation settings.");
  if (row && !["runs","activations","explain","samples"].includes(view)) fail("Choose a row in runs, activations, explain or samples.");
  if (tick !== undefined && view !== "explain" && view !== "rows") fail("Use tick with rows or explain.");
  if (side && view !== "explain") fail("Use a bound with explain.");
  const programs = contract ? a.timing.filter((p)=>p.path===contract) : a.timing;
  if (!programs.length) fail("Choose a contract from the timing summary.");
  if (view!=="summary" && programs.length!==1) fail("Choose one contract by its full instance path.");
  const source=await releaseId(a.book);
  const trace=q.trace ? await inspectFile(a,q.trace) :
    simulationInput(a,recorded ?? evaluate(a,args.settings,finer,false,args.exercise),source);
  const through=q.through ?? trace.through;
  if (through > trace.through || (tick ?? 0)>through) fail("Choose a tick inside the observed prefix.");
  const expected = await traceId(a,trace,through);
  if (q.expected && expected!==q.expected) fail("New timing evidence. Read the summary before continuing.");
  const { offset=0,limit=8 } = args;
  const page=<T>(rows:T[])=>({
    expected,total:rows.length,items:rows.slice(offset,offset+limit),
    ...(rows.length>offset+limit ? {next:offset+limit} : {})
  });
  if (view==="summary") {
    const rows = programs.map((p)=>review(monitor(p,trace,through)));
    return {
      ...page(rows),source,origin:trace.origin,through,dt:trace.dt,start:trace.start,unit:a.book.time.unit,
      passed:rows.filter((s)=>s.status==="pass").length,
      note:"Sampled only. Open needs more evidence. Untested means a condition was never established."
    };
  }
  const p = programs[0];
  if (view==="program") return {expected,scope:p.scope,contract:p.contract};
  const t=monitor(p,trace,through);
  if (view==="rows") return page([...t.cells.values()].map((r)=>({id:r.row.id,op:r.row.op,...describePoint(r,tick ?? 0)})));
  if (view==="conditions") return page(conditions(t));
  const cell=row ? t.cells.get(row) : t.root;
  if (!cell) fail("Choose an existing row in this contract.");
  if (view==="activations") {
    if (row && cell.row.op!=="implies") fail("Choose an implication row.");
    return { expected, ...activations(t,row,offset,limit) };
  }
  if (view==="runs") return page(runs(cell));
  if (view==="explain") return page(explain(t,row,tick,side));
  const items=Array.from({length:Math.max(0,Math.min(through+1-offset,limit))},(_,i)=>({
    tick:i+offset, time:trace.start+(i+offset)*trace.dt, ...describePoint(cell,i+offset)
  }));
  return {expected,total:through+1,items,...(through+1>offset+limit ? {next:offset+limit} : {})};
}
