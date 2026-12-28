import {z} from "zod";
import {decimal,type Q} from "../invariance/fraction";
import type {Study} from "./partition";
import {optimize} from "./search";

export const sweep=z.strictObject({tick:z.number().positive(),count:z.number().int().min(1).max(4096)});
export type Sweep=z.infer<typeof sweep>;

// A larger hold horizon only widens the true box behind a reading.
// Any tree feasible at tick j is feasible at every earlier tick. Test
// the endpoints and bisect integer tick indices, using exact products.
export function duration(study:Study,grid:Sweep){
  const {count,tick}=sweep.parse(grid);
  const step=decimal(tick);
  const trials:{index:number;horizon:Q;possible:boolean;cost?:number;leaves:number}[]=[];
  let boxes=0,visits=0;
  function test(index:number){
    const horizon=step.times(decimal(index));
    const sensors=study.sensors.map(s=>({...s,radius:s.error.plus(horizon.times(s.drift))}));
    const p=optimize({...study,horizon,sensors});
    const possible=!!p.leaves;
    boxes+=p.work.boxes;
    visits+=p.work.visits;
    trials.push({index,horizon,possible,cost:p.cost,leaves:p.leaves});
    return possible;
  }
  let lo=-1,hi=count+1;
  if(test(0)){
    lo=0;
    if(test(count))lo=count;
    else{
      hi=count;
      while(hi-lo>1){
        const mid=Math.floor((lo+hi)/2);
        if(test(mid))lo=mid;
        else hi=mid;
      }
    }
  }else hi=0;
  return {step,count,trials,boxes,visits,
    last:lo<0?null:step.times(decimal(lo)),
    first:hi>count?null:step.times(decimal(hi)),external_action_authorized:false as const};
}
export type Duration=ReturnType<typeof duration>;
