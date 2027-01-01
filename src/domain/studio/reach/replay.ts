import {fail} from "../format";
import {zero as none,type Q} from "../invariance/fraction";
import {add,enclose,real,times,unit,type Box,type Interval} from "./interval";
import {clock,type Kernel} from "./bounds";

export type Segment={begin:number;end:number;signs:string};
export function compress(history:string[],stop:number){
  const steps:Segment[]=[];
  // The solver indexes time to go. The operator needs time since start.
  for(let i=0;i<stop;i++){
    const signs=history[stop-1-i];
    const prev=steps.at(-1);
    if(prev&&prev.signs===signs)prev.end=i+1;
    else steps.push({begin:i,end:i+1,signs});
  }
  return steps;
}
export function pattern(signs:string,rates:Q[]){
  return rates.map((x,i)=>signs[i]==="+"?x:signs[i]==="-"?x.neg():none);
}
export function replay(k:Kernel,turns:Box[],rates:Q[],steps:Segment[],stop:number,target:number){
  const stack:(Box|undefined)[]=[];
  const zero=unit(rates.length).map(()=>[{l:0n,h:0n}]);
  const path:{tick:number;low:Q;high:Q}[]=[];
  const sample=(tick:number,v:Interval)=>{
    if(v.h<v.l)fail("A replay interval was reversed.");
    path.push({tick,low:real(v.l),high:real(v.h)});
  };
  sample(0,zero[target][0]);
  const every=Math.ceil(stop/64);
  let time=0;
  let last=zero;
  for(const row of steps){
    const {begin,end,signs}=row;
    if(begin!==time||end<=begin||end>stop||!Number.isInteger(end)||
      signs.length!==rates.length||!/^[+0-]+$/.test(signs))fail("Invalid signed replay interval.");
    const rate=pattern(signs,rates).map(v=>[enclose(k.step.times(v))]);
    const move=times(k.mean,rate);
    for(let tick=begin+1;tick<=end;tick++){
      let value=move,level=0;
      // Compose a binary tree of constant-input responses. Each occupied
      // slot holds an interval for that block acting from the zero state.
      while(stack[level]){
        value=add(times(turns[level],stack[level]!),value);
        stack[level++]=undefined;
      }
      stack[level]=value;
      if(tick===stop||tick%every===0||steps.length<=48&&tick===end){
        last=zero;
        for(let i=stack.length-1;i>=0;i--)if(stack[i])last=add(times(turns[i],last),stack[i]!);
        sample(tick,last[target][0]);
      }
    }
    time=end;
  }
  if(time!==stop)fail("The replay did not reach the specified horizon.");
  return {stop,at:clock(k,stop),steps,path,final:last.map(([v])=>({low:real(v.l),high:real(v.h)}))};
}
