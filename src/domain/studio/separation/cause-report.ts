import {z} from "zod";
import {canonicalJson, sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {address, BOUNDS, fail} from "../format";
import {releaseId} from "../release";
import {indexStructure} from "../structure/tree";
import {analyzeRoutes, settings} from "./study";
import {analyzeCauses, assumptions, type CauseStudy} from "./causes";

export const format = "fabric1.causes.v1";
const request = settings.extend({
  direction:z.enum(["influence","wiring"]).default("influence"), causes:assumptions
});
const number = z.number().int().min(0).max(BOUNDS.links-1);
const query = request.extend({
  section:z.enum(["summary","events","selection","membership","impact","survivor","loads","trace","uncovered"]).default("summary"),
  event:number.optional(), charge:number.optional(),
  expected:z.string().regex(/^fs_[a-f0-9]{64}$/).optional(),
  expectedStudy:z.string().regex(/^fc_[a-f0-9]{64}$/).optional()
});

function record(c:CauseStudy, source:string) {
  const {r, options, result} = c;
  return {format,source,scope:r.view.root.path,
    settings:{focus:r.from.path,to:r.to.path,direction:r.index.direction,depth:r.view.level,
      omit:[...r.omit].sort((a,b)=>a-b),causes:options},
    result, external_action_authorized:false};
}
export async function exportCauses(c:CauseStudy) {
  return record(c,await releaseId(c.r.index.a.book));
}
function run(a:Assembly,path:string, q:z.output<typeof request>) {
  const {direction,causes,focus,to,depth,omit} = q;
  return analyzeCauses(analyzeRoutes(indexStructure(a,direction),path,{focus,to,depth,omit}),causes);
}
export async function restoreCauses(a:Assembly,text:string) {
  if (new TextEncoder().encode(text).length > 2*1024*1024) fail("Choose a cause study up to 2 MiB.");
  const file = JSON.parse(text);
  if (file?.format !== format || !z.union([address,z.literal("")]).safeParse(file.scope).success)
    fail("Choose a Fabric1 cause study.");
  const source = await releaseId(a.book);
  if (source !== file.source) fail("Load the original system revision first.");
  const parsed = request.safeParse(file.settings);
  if (!parsed.success) fail("Check the cause settings.");
  const c = run(a,file.scope,parsed.data);
  if (canonicalJson(file) !== canonicalJson(record(c,source)))
    fail("The cause results do not match the recalculation.");
  return c;
}

export async function inspectCauses(a:Assembly,path:string,input:unknown,offset=0,limit=12) {
  const parsed = query.safeParse(input);
  if (!parsed.success) fail("Check the cause settings, section and endpoints.");
  const {section,event,charge,expected,expectedStudy,...q} = parsed.data;
  if ((section === "membership") !== (event !== undefined)) fail("Use one event ID only for membership.");
  if ((section === "trace") !== (charge !== undefined)) fail("Use one charge ID only for trace.");
  if ((offset || section !== "summary") && !expectedStudy) fail("Pin the summary study in expectedStudy before reading evidence.");
  if ((q.omit.length || q.causes.events.length || q.causes.excluded.length) && !expected)
    fail("Pin the system revision in expected before using wire or cause IDs.");
  const source = await releaseId(a.book);
  if (expected && expected !== source) fail("The system changed. Request a new summary.");
  const c = run(a,path,q);
  const {r,options,summary,result,groups,events} = c;
  const study = "fc_"+await sha256Hex(canonicalJson(record(c,source)));
  if (expectedStudy && expectedStudy !== study) fail("The study changed. Recheck the endpoints and assumptions.");
  if (section === "summary") return {source,study,scope:path,focus:q.focus,to:q.to,direction:q.direction,depth:q.depth,
    omitted:q.omit.length,...summary,external_action_authorized:false};
  function read<T>(rows:T[], project:(key:T,id:number)=>unknown) {
    const items:unknown[] = [], encoder = new TextEncoder();
    let size = 0;
    for (let i=offset; i<Math.min(rows.length,offset+limit); i++) {
      const value = project(rows[i],i);
      size += encoder.encode(JSON.stringify(value)).length;
      if (items.length && size > 12000) break;
      items.push(value);
    }
    const end = offset + items.length;
    return {source,study,section,event,charge,total:rows.length,items,next:end<rows.length?end:undefined,external_action_authorized:false};
  }
  function label(id:number) {
    const group = groups[id];
    return {id,name:group.name,cost:group.cost,assigned:group.wires.length,active:events[id].wires.length,
      selected:c.chosen.has(id),excluded:c.excluded.has(id),load:c.used[id]};
  }
  function wire(rank:number) {
    const {wire:w} = r.byRank.get(rank)!;
    return {rank,from:w.source,to:w.target,kind:w.kind,omitted:r.omit.has(rank)||undefined};
  }
  if (section === "events") return read(groups,(_,i)=>label(i));
  if (section === "selection") return read(result.selected,label);
  if (section === "impact") return read(result.removed,wire);
  if (section === "survivor") return read(result.survivor,wire);
  if (section === "uncovered") return read(r.edges.filter(e=>!c.hits.has(e.rank)),e=>wire(e.rank));
  if (section === "membership") return read((groups[event!] ?? fail("Choose a cause from events.")).wires,wire);
  if (section === "trace") return read((result.charges[charge!] ?? fail("Choose a route from loads.")).path,wire);
  return read(result.charges,(entry,id)=>({id,weight:entry.weight,steps:entry.path.length,mode:options.mode}));
}
