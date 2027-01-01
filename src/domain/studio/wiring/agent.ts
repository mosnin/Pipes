import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {address,fail} from "../format";
import {releaseId} from "../release";
import {analyze,identify,initial,lookup,planSettings,policyId,rotating} from "./contingency";
import {circuits} from "./circuits";
import {explain} from "./explain";
import {ports,requestSchema} from "./compile";
import {certify,digest,preview,starting} from "./record";

const query=z.strictObject({
  show:z.enum(["summary","ports","readings","rows","choices","links","tests","preview","explain","circuits","steps","fallback","route"]).default("summary"),
  scope:z.union([z.literal(""),address]).optional(),rank:z.number().int().min(0).optional(),loop:z.number().int().min(0).max(11).optional(),
  example:z.literal("rotation").optional(),settings:planSettings.optional(),policy:policyId.optional(),
  observed:z.record(address,z.number().finite()).optional(),
  request:requestSchema.optional(),expected:digest.optional()
});
export async function inspect(a:Assembly,raw:unknown,offset=0,limit=6){
  const v=parse(query,raw);
  if((v.show==="steps")!==(v.loop!==undefined))fail("Choose loop only for steps.");
  const adaptive=v.show==="fallback"||v.show==="route";
  if(!adaptive&&v.settings)fail("Use settings only when planning or reading a startup route.");
  if((v.show==="route")!==!!v.policy||(v.show==="route")!==!!v.observed)
    fail("For route, give both policy and observed. Omit them for other views.");
  if(v.example&&(v.request||v.show==="ports"||v.show==="readings"||v.show==="preview"))
    fail("Use the rotating example by itself for inspection.");
  function page<T>(rows:T[],max=8){
    const items=rows.slice(offset,offset+Math.min(max,limit));
    const next=offset+items.length;
    return {total:rows.length,items,...(next<rows.length?{next}:{})};
  }
  const base={source:await releaseId(a.book),draft_only:true,external_action_authorized:false};
  if(v.show==="ports"||v.show==="readings"){
    if(v.request||v.expected||v.rank!==undefined)fail("Discover ports or readings without a study.");
    if(v.show==="readings"){
      if(v.scope!==undefined)fail("Measurements refer to the entire system.");
      return {...base,...page(a.goals.map((g,i)=>[i,g.name,g.variable,g.reading,g.min??null,g.max??null]),6)};
    }
    const {sources,targets}=ports(a,v.scope??"");
    return {...base,...page([...sources.map(p=>["out",p.path,p.unit,p.blocked??null]),
      ...targets.map(p=>["in",p.path,p.unit,p.blocked??null])])};
  }
  if(v.scope!==undefined)fail("Use request.scope when searching one occurrence.");
  const single=v.show==="steps"||v.show==="circuits"||v.show==="explain"||v.show==="links"||v.show==="tests"||v.show==="preview";
  if(single!==(v.rank!==undefined))fail("Supply rank for one layout only.");
  if(v.show!=="summary"&&!v.expected)fail("Provide expected from the wiring summary.");
  if(v.show==="preview"){
    const {checked,report}=await preview(a,{rank:v.rank!,expected:v.expected!,request:v.request});
    const {assignment,objective}=report.candidates.find(r=>r.rank===v.rank)!;
    return {...base,checked,rank:v.rank,assignment,objective,expected:report.expected};
  }
  const p=await certify(a,v.example?rotating(a)??fail("Rotation needs the original cooling yard."):v.request??starting(a));
  if(v.expected&&v.expected!==p.expected)fail("The wiring evidence changed.");
  const context={...base,expected:p.expected};
  if(v.show==="summary"){
    const best=p.candidates.find(r=>r.rank===p.summary.best);
    return {...context,...p.summary,loads:p.request.loads.length+1,inputs:p.targets.length,
      outputs:p.sources.length,baseline:p.original?.status,...(p.shortage?{shortage:p.shortage}:{}),
      ...(best?{assignment:best.assignment,worst:best.worst,objective:best.objective}:{})};
  }
  if(adaptive){
    const plan=analyze(a,p,v.settings??initial(p.request));
    const {policy}=await identify(p,plan);
    const {status,chosen,witness,least,withinBudget,cheapest,confusable,levels}=plan.result;
    const tag={...context,policy,complete:p.summary.complete,startup_only:true};
    const sign=p.request.objective?.direction==="max"?-1:1;
    const value=(loss?:number)=>p.request.objective&&loss!==undefined?sign*loss:undefined;
    if(v.show==="route"){
      if(v.policy!==policy)fail("The startup plan changed. Repeat the planning step.");
      const {loss,...match}=lookup(plan,v.observed!);
      return {...tag,...match,worst:value(loss)};
    }
    if(!chosen)return {...tag,status,least,withinBudget,cheapest,
      costs:levels.map(r=>r.lowestCost),counts:plan.counts,witness,...(status==="ambiguous"?{confusable}:{})};
    return {...tag,status,least,required:plan.required,cost:chosen.cost,worst:value(chosen.loss),
      use:chosen.use,ranks:chosen.ranks};
  }
  if(v.show==="rows")return {...context,...page(p.candidates.map(c=>
    [c.rank,c.status,c.misses,c.objective??null,c.worst??null]),16)};
  if(v.show==="choices"){
    return {...context,...page(p.targets.flatMap((t,i)=>p.sources.map((s,j)=>
      [i,j,t.path,s.path,p.constraints[i][j],p.support[i][j]])))};
  }
  const c=p.candidates.find(r=>r.rank===v.rank)??fail("Choose a rank from this study.");
  if(v.show==="circuits"||v.show==="steps"){
    if(c.status==="invalid")fail("Choose a layout with a completed simulation.");
    const {cycles,open}=circuits(a,p.request,c.rank);
    if(v.show==="circuits")return {...context,rank:c.rank,open,nominal:true,
      ...page(cycles.map((r,i)=>[i,r.sign,r.edges.length,r.inputs,r.ties,r.delayed]),4)};
    const entry=cycles[v.loop!]??fail("Choose a loop in this layout.");
    return {...context,rank:c.rank,loop:v.loop,sign:entry.sign,...page(entry.edges.map(e=>
      [e.from,e.to,e.polarity,e.material,e.delayed]),4)};
  }
  if(v.show==="explain")return {...context,rank:c.rank,complete:p.summary.complete,...explain(p,c.rank)};
  if(v.show==="links")return {...context,rank:c.rank,...page(c.assignment.map((j,i)=>[p.sources[j].path,p.targets[i].path]))};
  return {...context,rank:c.rank,status:c.status,issue:c.issue,...page(c.runs,3)};
}
