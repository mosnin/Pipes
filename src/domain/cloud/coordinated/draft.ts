import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import type {Version} from "../records";
import {invalid,parse,planOf,type Plan} from "../plan";
import {revisedHierarchy} from "../hierarchy";
import {agreementSchema} from "../turn-policy";
import {barriers,outline,requireFit,reviewGroup,sourceTracks} from "./blocks";
import {synthesize,type Timing,type Complete} from "./game";
import type {Pool} from "../reservations/schema";

const engine="fabric1.coordination.v1";
export const coordinateSchema=agreementSchema.extend({
  version:z.string().regex(/^bp_[a-f0-9]{20,32}$/),expected:z.string().regex(/^[a-f0-9]{64}$/)
});
export type CoordinateRequest=z.infer<typeof coordinateSchema>;

function link(plan:Plan,g:Complete,input:Pool) {
  const wave=barriers(plan,g);
  const leader=g.tracks[0].id;
  const team=reviewGroup(plan,g);
  const tasks=plan.tasks.map(t=>{
    const m=g.moves.find(x=>x.id===t.id);
    const after=wave.get(t.id);
    if(!after)return t;
    const wait=after.length?{needs:[...t.needs,...after],waitOnly:[...t.waitOnly??[],...after]}:{};
    if(!m)return {...t,...wait};
    const duties=t.duties??[];
    const side=m.owner==="dispatcher"?"build":"review";
    return {...t,...(t.id===leader?{turn:{...t.turn!,agreement:{timing:g.mode,input}}}:{}),
      ...wait,
      duties:duties.some(d=>d.group===team)?duties:[...duties,{group:team,side}]};
  });
  return planOf({...plan,tasks,name:("Coordinated · "+plan.name).slice(0,100)});
}

/** Validate the proposed execution graph before handing the caller a
 * digest. A slot-feasible calculation can still contradict an existing
 * dependency or exceed the plan size or fan-in limits. */
export async function coordinate(version:string,source:Plan,raw:Pool,timing:Timing) {
  const {input,tracks}=sourceTracks(source,raw);
  const g=requireFit(synthesize(tracks,input.capacity,timing));
  const plan=link(source,g,input),summary=outline(g);
  const expected=await sha256Hex(canonicalJson([engine,version,input,timing,source,summary,plan]));
  const request={version,input,timing,expected};
  return {plan,request,summary};
}

export async function coordinateVersion(source:Version,raw:unknown) {
  const spec=parse(coordinateSchema,raw);
  if(spec.version!==source.id||source.state==="retired")invalid("Choose an active version.");
  const {plan,request}=await coordinate(source.id,source.plan,spec.input,spec.timing);
  if(request.expected!==spec.expected)invalid("The coordinated choices changed. Review the schedule again.");
  return {plan,pins:source.pins,sources:source.sources,hierarchy:revisedHierarchy(source,plan)};
}
