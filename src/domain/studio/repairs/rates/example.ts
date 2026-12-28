import type {ClockChange,ClockState,Log} from "../../../../../integrations/fabric1/clocks.mjs";

// Bounded example from a labelled service. The holdout regime is chosen
// only at the split, so the two training paths are byte-for-byte identical.
// A monitor goes offline for a day while the physical process continues.
export function clockExample(request:string,drift=false):Log{
  const h=3600000,day=24*h;
  const duration=90*day,split=60*day;
  const sizes=[1,1,1,1,3,3],crews=1;
  const map=sizes.flatMap((v,i)=>Array(v).fill(i));
  const initial="U".repeat(map.length),changes:ClockChange[]=[];
  const truth:ClockState[]=Array(map.length).fill("U");
  const visible:ClockState[]=truth.slice();
  const reference=[[.01,.01,.0625,.0625,.125,.125],[1,1,.5,.5,1,1]];
  const early=[[.012,.016,.017,.108,.048,.133],[1.3,.7,.91,.29,1.9,1.2]];
  const wait:number[]=[];
  let seed=721491;
  const uniform=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)+.5)/4294967296;
  let t=0;
  for(const end of [19*day,20*day,split,duration]){
    const rates=t>=split&&drift?reference:early;
    while(t<end){
      const moves=truth.map((s,i)=>s==="Q"?0:rates[s==="U"?0:1][map[i]]);
      const sum=moves.reduce((s,v)=>s+v,0);
      t=Math.min(end,t+Math.max(1,Math.ceil(-Math.log(uniform())*h/sum)));
      if(t<end){
        let pick=uniform()*sum,i=0;
        while(i+1<moves.length&&pick>=moves[i])pick-=moves[i++];
        if(truth[i]==="U"){
          truth[i]=wait.length?"Q":"R";
          wait.push(i);
        }else{
          truth[i]="U";
          wait.shift();
          if(wait.length)truth[wait[0]]="R";
        }
      }
      for(let i=0;i<truth.length;i++){
        const state=i===5&&t>=19*day&&t<20*day?"?":truth[i];
        if(visible[i]===state)continue;
        visible[i]=state;
        changes.push([t,i,state]);
      }
    }
  }
  return {format:"fabric1.clock-log.v1",request,basis:"synthetic",sizes,crews,initial,duration,split,changes};
}
