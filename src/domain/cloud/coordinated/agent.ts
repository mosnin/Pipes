import {z} from "zod";
import {invalid,parse,type Plan} from "../plan";
import type {Version} from "../records";
import type {Project} from "../runtime";
import {poolSchema} from "../reservations/schema";
import {compare,groupsOf,outline,requireFit,type Group} from "./blocks";
import {coordinate} from "./draft";
import {measure,trace,obstruction} from "./play";

const timing=z.enum(["prior","current"]);
const prefix=z.array(z.number().int().min(0).max(3)).max(128);
const anchor=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/);
const proposal={timing,input:poolSchema};
export const query=z.discriminatedUnion("show",[
  z.strictObject({show:z.literal("compare"),input:poolSchema}),
  z.strictObject({show:z.literal("trace"),...proposal,prefix:prefix.optional()}),
  z.strictObject({show:z.literal("obstruction"),...proposal,prefix:prefix.optional()}),
  z.strictObject({show:z.literal("coordinate"),...proposal}),
  z.strictObject({show:z.literal("groups")}),
  z.strictObject({show:z.literal("waves"),anchor:anchor.optional()})
]);

function page<T>(all:T[],offset:number,limit:number){
  const end=offset+limit;
  return {total:all.length,items:all.slice(offset,end),...(end<all.length?{next:end}:{})};
}

export function historyOf(group:Group,project:Project){
  return new Map(group.g.moves.flatMap(m=>{
    const r=project.work[m.id].turn;
    return r?[[m.id,r.lane] as const]:[];
  }));
}

export function groupOf(plan:Plan,id?:string){
  const {groups}=groupsOf(plan);
  const group=id===undefined&&groups.length===1?groups[0]:groups.find(g=>g.anchor===id);
  return group??invalid("Choose one coordinated group using its entry ID.");
}

export function brief(group:Group){
  return {anchor:group.anchor,unit:group.spec.input.unit,capacity:group.spec.input.capacity,
    sequences:group.g.tracks.length,...outline(group.g)};
}

export function progress(plan:Plan,p:Project,id:string|undefined,offset:number,limit:number){
  const group=groupOf(plan,id);
  const history=historyOf(group,p);
  const {slots,...status}=measure(group.g,history);
  return {project:p.id,rev:p.rev,state:p.state,version:p.version,...brief(group),...status,...page(slots,offset,limit)};
}

export async function inspect(v:Version,q:z.infer<typeof query>,offset:number,limit:number) {
  const version=v.id;
  if(q.show==="groups")return {version,...page(groupsOf(v.plan).groups.map(brief),offset,limit)};
  if(q.show==="waves"){
    const group=groupOf(v.plan,q.anchor);
    return {version,...brief(group),...page(group.g.moves.map(m=>{
      const t=group.g.tracks[m.cell];
      return {...m,entry:t.id,amounts:t.amounts};
    }),offset,limit)};
  }
  if(q.show==="coordinate"){
    if(v.state==="retired")invalid("Choose an active version.");
    const {request,summary}=await coordinate(version,v.plan,q.input,q.timing);
    return {proposal:{pool:request},...summary};
  }
  const {total,external,prior,current}=compare(v.plan,q.input);
  if(q.show==="compare")return {version,baseline:total,outside:external,prior:outline(prior),current:outline(current)};
  const g=q.timing==="current"?current:prior;
  if(g.status==="incomplete")invalid("Reduce the coordination study before opening a trace.");
  if(q.show==="obstruction"){
    const {rows,...result}=obstruction(g,q.prefix??[],512);
    return {version,mode:q.timing,...result,...page(rows.map(r=>({...r,...g.moves[r.move]})),offset,limit)};
  }
  return {version,mode:q.timing,assumed:(q.prefix??[]).length,
    ...page(trace(requireFit(g),q.prefix??[]),offset,limit)};
}

export function parseQuery(raw:unknown){return parse(query,raw);}
