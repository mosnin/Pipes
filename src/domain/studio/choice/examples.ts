import type { Assembly } from "../assemble";
import { presets } from "../continuous/examples";
import type { Input } from "./grid";

// All values in the service example are illustrative. Costs and delay
// charges use the same loss unit. Negative excess passes a limit.
function service():Input{
  const rows=[];
  for(const volume of [0,1])for(const privateData of [0,1])for(const shift of [0,1]){
    rows.push({at:[volume,privateData,shift],values:{
      triage:[5+shift,volume?4:-5,privateData?1:0],
      review:[37+shift*3,volume?3+shift:-2,0],
      reserve:[95+shift*5,-4,0]
    }});
  }
  return {kind:"grid",problem:{id:"Service",unit:"credits",regret:12,
    axes:[{name:"volume",levels:["steady","surge"],observable:true},
      {name:"scope",levels:["routine","restricted"],observable:true},
      {name:"shift",levels:["day","night"],observable:false}],
    alternatives:["triage","review","reserve"],limits:["lateness","exposure"],rows},
    max_wait:5,probes:{volume:{cost:2,delay:2},scope:{cost:3,delay:3}}};
}

export function examples(a:Assembly){
  const result:{key:string;label:string;plan:Input}[]=[];
  const match=presets(a).find(x=>x.key==="rates");
  if(match&&["left.spin","right.spin","left.x.decay","right.x.decay"].every(path=>a.controls.has(path))){
    const test=match.plan;
    const model:Input={kind:"system",id:"Correction",unit:"credits",regret:12,max_wait:5,
      probes:{left:{cost:2,delay:3},right:{cost:3,delay:2}},
      axes:["left","right"].map(name=>({name,levels:["slow","fast"],observable:true,path:name+".spin",settings:[.25,.75]})),
      alternatives:[{name:"standard",settings:{},cost:0},{name:"rightOnly",settings:{"right.x.decay":2},cost:30},
        {name:"both",settings:{"right.x.decay":2,"left.x.decay":2},cost:90}],
      trial:{...test,intervals:128,targets:test.targets.map(t=>t.path==="left.y.error"?{...t,lo:-.55,hi:.55}:t)}};
    result.push({key:"sensors",label:"Rotating instruments",plan:model},
      {key:"deadline",label:"Short deadline",plan:{...model,max_wait:3}},
      {key:"coarse",label:"Coarse intervals",plan:{...model,trial:{...model.trial,intervals:8}}});
  }
  const support=service();
  result.push({key:"service",label:"Support team",plan:support});
  if(support.kind==="grid"){
    const hidden=structuredClone(support);
    hidden.problem.axes[0].observable=false;
    delete hidden.probes.volume;
    result.push({key:"blind",label:"Unreported volume",plan:hidden});
  }
  return result;
}
