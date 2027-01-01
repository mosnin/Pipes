import type {Assembly} from "../assemble";
import {fail} from "../format";
import {combine,exportsValue,rankSchema,safe,within,type Policy} from "./policy";
import {includeFixed,reduceTree,type Point} from "./solve";
import {compileTree,type Branch,type Tree} from "./tree";

export type Observation={
  path:string;name:string;accepted:boolean;local:boolean;cost:number;changes:number;
  option?:string;choice?:number;label?:string;values:number[];output:number[]
};
export type Witness={rank:string;cost:number;changes:number;feasible:boolean;rows:Observation[]};

/** Rebuild a single concrete installation, including its internal values.
 * An infeasible child invalidates its ancestors even if its siblings have
 * enough surplus to hide the local failure in the parent aggregate. */
export function witness(tree:Tree,id:string):Witness{
  if(!rankSchema.safeParse(id).success)fail("Use the complete decimal configuration rank.");
  const index=tree.space.decode(BigInt(id));
  const rows:Observation[]=[];
  function visit(b:Branch):Observation {
    const children=b.children.map(visit);
    const choice=b.slot===undefined?undefined:index[b.slot];
    const selected=choice===undefined?undefined:b.choices[choice];
    const cost=selected?selected.cost:children.reduce((n,x)=>n+x.cost,0);
    const changes=selected?(choice?1:0):children.reduce((n,x)=>n+x.changes,0);
    const values=selected?[...selected.values]:includeFixed(b,b.ops.map((op,i)=>
      children.map(c=>c.output[i]).reduce((l,r)=>safe(combine(l,r,op)))));
    const local=values.every((v,i)=>within(v,b.rules[i]));
    const accepted=local&&children.every(c=>c.accepted);
    const row={path:b.path,name:b.name,accepted,local,cost,changes,values,
      output:values.map((v,i)=>safe(exportsValue(v,b.rules[i]))),
      ...(selected?{option:selected.option,choice,label:selected.name}:{})};
    rows.push(row);
    return row;
  }
  const first=visit(tree.root);
  const description=tree.space.describe(index);
  if(!description||description.rank!==id||first.cost!==description.cost||first.changes!==description.changes)
    fail("This rank no longer matches its library.");
  return {rank:id,cost:first.cost,changes:first.changes,feasible:first.accepted,rows:rows.reverse()};
}

export function replayPoint(tree:Tree,point:Point){
  const w=witness(tree,point.rank);
  if(!w.feasible||w.cost!==point.cost||w.changes!==point.changes||
     (tree.axis>=0&&w.rows[0].output[tree.axis]!==point.value))fail("The sizing result failed its assignment check.");
  return w;
}
export function sizeSystem(a:Assembly,input:unknown) {
  const tree=compileTree(a,input);
  const summary=reduceTree(tree);
  const best=summary.best?replayPoint(tree,summary.best):undefined;
  return {policy:tree.policy,summary,best,tree};
}

/** Call only after selecting a frontier point. Conditions must remain
 * outside the replacement positions. Pass the full policy into the
 * study so replay can check the allocation against the original release. */
export function checkSizing(a:Assembly,request:{
  sizing?:{policy:Policy;rank:string};
  synthesis?:{ranks?:string[];budget?:number;trials:number};
  axes:unknown[];response?:unknown;exercise?:string;calibration?:unknown;resilience?:unknown;schedules?:unknown;
  paired?:boolean;finer:boolean;design:Record<string,number>[];validation:Record<string,number>[]
}){
  if(!request.sizing)return;
  const {rank,policy}=request.sizing,p=request.synthesis;
  if(rank==="0"||p?.ranks?.length!==1||p.ranks[0]!==rank||p.trials!==2||p.budget!==undefined||
     request.axes.length||request.exercise||request.schedules||request.calibration||request.response||request.resilience||
     !request.paired||!request.finer)fail("Compare one sized alternative with the original at both time steps.");
  const {summary,tree}=sizeSystem(a,policy);
  const hit=summary.frontier.find(x=>x.rank===rank)??fail("Choose a configuration from this sizing frontier.");
  replayPoint(tree,hit);
  for(const point of [...request.design,...request.validation])for(const path of Object.keys(point)){
    if(a.book.family!.slots.some(s=>path===s.path||path.startsWith(s.path+".")))
      fail("Keep the sizing library fixed. Put operating conditions on the host.");
    for(const field of policy.fields)if("reservation" in field.source){
      const resource=field.source.reservation;
      for(const scope of a.scopes.values()){
        const rule=scope.definition.reservations?.find(r=>r.pool===resource);
        if(typeof rule?.own==="string"&&path===(scope.path?scope.path+".":"")+rule.own)
          fail("The operating conditions cannot change a reservation used for sizing.");
      }
    }
  }
}
