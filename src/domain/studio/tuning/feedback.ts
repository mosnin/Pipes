import type {Assembly} from "../assemble";
import type {Settings} from "../evaluate";
import {fail,ModelError} from "../format";
import {Work} from "../invariance/polynomial";
import {Budget} from "../stability/integer";
import {family} from "../stability/model";
import {spectrum,total,type Counts} from "../stability/linear";
import {components,sub} from "../stability/range";
import type {Cases} from "./validation";

export type Mode="required"|"observe";
export type Verdict={counts?:Counts;issue?:string};
export function message(v:Verdict){
  if(!v.counts)return v.issue??"Feedback stability could not be checked.";
  const {growing,axis}=v.counts;
  if(growing)return growing+" growing feedback "+(growing===1?"mode.":"modes.");
  if(axis)return axis+" feedback "+(axis===1?"mode":"modes")+" on the imaginary axis.";
}

/** Fixed affine equations only. Never infer decay from a simulation
 * horizon. A component checked on its own can omit a coupling, so each
 * exact calculation includes the entire installation. */
export function feedback(source:Assembly,mode:Mode){
  const algebra=new Work(),meter=new Budget();
  const coupled=new Map<string,Counts>(),evaluations=new Map<string,Verdict>();
  let reused=0;
  function inspect(a:Assembly,inputs:Settings={}):Verdict{
    // Within this study changes can only replace constants on the
    // original topology. Key them by the effective installed values.
    const edits=Array.from(a.controls,([k,v])=>[k,Object.hasOwn(inputs,k)?inputs[k]:v] as const)
      .filter(([k,v])=>source.controls.get(k)!==v);
    const key=JSON.stringify(edits);
    const cached=evaluations.get(key);
    if(cached){reused++;return cached;}
    let result:Verdict;
    try{
      if(source.book.scenarios?.length)
        fail("Timed changes require a switching analysis. Select a fixed system to require decay.");
      const {matrix}=family(a,inputs,undefined,algebra);
      // An input can change only a constant term or an initial state.
      // Equal matrices have identical homogeneous responses.
      const blocks=components(matrix,matrix.map((_,i)=>i)).map(ids=>{
        const block=sub(matrix,ids),key=JSON.stringify(block);
        let counts=coupled.get(key);
        if(!counts){
          const {decaying,growing,axis}=spectrum(block,meter);
          counts={decaying,growing,axis};
          coupled.set(key,counts);
        }
        return counts;
      });
      result={counts:total(blocks)};
    }catch(e){
      if(!(e instanceof ModelError))throw e;
      result={issue:e.message};
    }
    evaluations.set(key,result);
    return result;
  }
  function reject(inputs:Assembly[]){
    if(mode!=="required")return;
    for(const a of inputs){
      const issue=message(inspect(a));
      if(issue)return issue;
    }
  }
  function finish(candidate:Assembly,hold:Cases){
    const conditions=[{name:"Base",changes:{}},...hold.design,...(hold.grid??[]),...hold.reserved];
    const cases=conditions.map(c=>{
      const before=inspect(source,c.changes),after=inspect(candidate,c.changes);
      return {name:c.name,before,after,issue:message(after)};
    });
    const first=cases.find(x=>x.issue);
    const blocked=first&&mode==="required"?first.name+" · "+first.issue:undefined;
    return {mode,cases,blocked,checked:evaluations.size,blocks:coupled.size,reused,polynomial:algebra.used,work:meter.work};
  }
  return {mode,inspect,reject,finish};
}
export type Guard=ReturnType<typeof feedback>;
