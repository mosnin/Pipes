import type {Assembly} from "../assemble";
import type {Plan,Target} from "./model";

export type Preset={key:string;label:string;plan:Plan};
export function paths(a:Assembly){
  const entries=[...a.variables.values()].filter(x=>x.part.kind!=="cloud"&&x.part.kind!=="agent");
  return {states:entries.filter(v=>v.part.kind==="stock").map(v=>v.path),
    constants:[...a.controls.keys()],outputs:entries.map(v=>v.path)};
}
export function presets(a:Assembly):Preset[]{
  const {states}=paths(a);
  const duration=Math.min(1e6,a.book.time.stop-a.book.time.start);
  const targets:Target[]=[];
  for(const g of a.goals){
    if(!["minimum","maximum"].includes(g.reading)||targets.some(t=>t.path===g.variable))continue;
    if(g.reading==="maximum"&&g.max!==undefined)targets.push({path:g.variable,hi:g.max});
    if(g.reading==="minimum"&&g.min!==undefined)targets.push({path:g.variable,lo:g.min});
    if(targets.length===8)break;
  }
  const base:Plan={duration,intervals:256,settings:{},inputs:[],starts:[],rates:[],targets};
  const installed:Preset={key:"installed",label:"Installed settings",plan:base};
  if(a.book.root==="regulator"&&a.controls.has("gain")&&a.controls.has("east.monitor.start")
    &&a.controls.has("west.monitor.start")&&states.includes("west.monitor.offset")&&states.includes("east.monitor.offset")){
    const plan:Plan={...base,duration:24,settings:{gain:8.926219649139105},
      inputs:["east","west"].map(path=>({path:path+".monitor.start",lo:-.55,hi:.25})),
      targets:["east","west"].map(path=>({path:path+".queue.offset",hi:1.5}))};
    const shared:Plan={...base,duration:6,settings:{gain:5,"east.queue.start":0},
      rates:[{state:"east.monitor.offset",rate:1,channel:"weather"},{state:"west.monitor.offset",rate:-1,channel:"weather"}],
      targets:[{path:"request",lo:-.01,hi:.01}]};
    return [{key:"short",label:"Candidate · 24 h",plan},
      {key:"long",label:"Candidate · 26 h",plan:{...plan,duration:26}},
      {key:"coarse",label:"Coarse readings · 24 h",plan:{...plan,intervals:64}},
      {key:"opposite",label:"Opposing reports",plan:shared},
      {key:"independent",label:"Independent reports",plan:{...shared,rates:shared.rates.map(({state,rate})=>({state,rate}))}},installed];
  }
  if(a.book.root==="platform"&&a.controls.has("left.spin")&&states.includes("right.y.error")){
    const plan:Plan={...base,duration:12,
      rates:["left","right"].map(k=>({state:k+".x.error",rate:1})),
      targets:["left.x","left.y","right.x","right.y"].map((k,i)=>{
        const hi=[.82,.45,.78,.55][i];
        return {path:k+".error",lo:-hi,hi};
      })};
    const turn:Plan={...base,duration:12.566370614359172,intervals:4,
      settings:{"left.spin":1,"left.x.decay":0,"left.y.decay":0},
      starts:[{path:"left.y.error",lo:.99,hi:1}],targets:[{path:"left.x.error",hi:.96,lo:-.96}]};
    return [{key:"rates",label:"Acceleration errors",plan},
      {key:"alias",label:"Between readings",plan:turn},
      {key:"correction",label:"Faster correction",plan:{...plan,settings:{"left.x.decay":2,"right.x.decay":2}}},installed];
  }
  return [installed];
}
