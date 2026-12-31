import type {Assembly,Goal} from "../assemble";
import {designTrials,measure,type Result} from "../evaluate";
import {fail,ModelError} from "../format";
import {finite,type Choice} from "./selection";

export function offsets(sel:Choice,delta:number){
  if(sel.summary.integer&&!Number.isInteger(delta))fail("Resource reservations need a whole-number change.");
  return Object.fromEntries(sel.items.map(({path,value})=>{
    const next=finite(value+delta);
    if(next===value)fail("This change is below numerical resolution for "+path+".");
    return [path,next];
  }));
}

export type Pair={delta:number;lower:number;upper:number;left:number;right:number;center:number;
  tolerance:number;moved:boolean;agrees:boolean;resolved:boolean};
export type Check={status:"matched"|"disagreement"|"flat"|"precision"|"discrete"|"budget"|"refused";pairs:Pair[];reason?:string};

/** Independent two-sided finite changes. Compare both directions, not
 * only their average: at a kink the central value can look convincing. */
export function probe(a:Assembly,source:Result,goal:Goal,sel:Choice,rounds:number):Check{
  const pairs:Pair[]=[];
  if(sel.summary.integer)return {status:"discrete",pairs};
  if(!rounds)return {status:"budget",pairs};
  const base=measure(a,source.run,goal);
  const test=designTrials(a);
  function read(delta:number){
    const next=test(offsets(sel,delta),false);
    return measure(a,next.run,goal);
  }
  const {slope,scale}=sel.summary;
  try{
    for(let i=0;i<rounds;i++){
      const h=Math.max(scale,.0001)*1e-5/(2**i);
      const lo=read(-h),hi=read(h);
      const left=finite((base.value-lo.value)/h),right=finite((hi.value-base.value)/h);
      const center=finite((hi.value-lo.value)/(2*h));
      const floor=256*Number.EPSILON*Math.max(1,Math.abs(base.value),Math.abs(lo.value),Math.abs(hi.value))/h;
      const size=Math.max(Math.abs(left),Math.abs(right),Math.abs(slope));
      const tolerance=finite(floor+size*.0005);
      const moved=lo.at!==base.at||hi.at!==base.at;
      pairs.push({delta:h,lower:lo.value,upper:hi.value,left,right,center,tolerance,moved,
        agrees:!moved&&Math.abs(left-slope)<=tolerance&&Math.abs(right-slope)<=tolerance,
        resolved:size>4*floor});
    }
  }catch(e){
    if(!(e instanceof ModelError))throw e;
    return {status:"refused",pairs,reason:e.message};
  }
  const status=pairs.some(p=>!p.agrees)?"disagreement":
    pairs.every(p=>p.resolved)?"matched":
    slope===0&&pairs.every(p=>!p.left&&!p.right)?"flat":"precision";
  return {status,pairs};
}
