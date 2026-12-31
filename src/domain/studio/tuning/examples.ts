import type {Assembly} from "../assemble";
import type {Request} from "./bounds";

export const craneControls=[
  {path:"gain",down:40,up:55},
  {path:"policy.drag",down:70,up:90},
  {path:"policy.sway",down:0,up:260},
  {path:"policy.lead",down:0,up:115}
];
export const fullLoad={name:"Full load",values:[{path:"payload",value:16}]};
export const middleLoad={name:"Intermediate",values:[{path:"payload",value:14}]};
export const craneStudy:Request={settings:craneControls,reserved:[fullLoad]};
export const packingStudy:Request={settings:[
  {path:"east.pack.limit",down:0,up:5,together:true},{path:"carrier.limit",down:0,up:8}
]};
export const dispatchStudy:Request={settings:[{path:"gain",down:6,up:0}],
  design:[{name:"Opening surge",values:[{path:"east.queue.start",value:1.1}]}],
  reserved:[{name:"Intermediate",values:[{path:"east.queue.start",value:1.05}]}]};
export const driveStudy:Request={settings:[{path:"control.regulator.kp",down:.19,up:.22},
  {path:"control.regulator.ki",down:.27,up:.85}]};

export function exampleStudy(a:Assembly):Request|undefined{
  // Never pre-authorize arbitrary constants in a custom system.
  const root=a.book.root;
  if(root==="crane"&&a.controls.get("gain")===85&&a.controls.get("payload")===12&&
      a.controls.get("policy.sway")===0&&a.controls.get("policy.lead")===0&&a.controls.get("policy.drag")===118)return craneStudy;
  if(root==="packing"&&a.controls.get("east.pack.limit")===8&&a.controls.get("carrier.limit")===16)return packingStudy;
  if(root==="regulator"&&a.controls.get("gain")===10&&a.controls.get("east.queue.start")===1)return dispatchStudy;
  if(a.controls.get("control.regulator.kp")===.34&&a.controls.get("control.regulator.ki")===.45)return driveStudy;
}

// These grids deliberately leave the fresh tests outside their finite
// product. Unknown installations always start without a challenge grid.
export const craneGrid:Request={settings:craneControls,
  challenge:{factors:[{path:"payload",values:[13,14,15,16]}],refinements:2},
  reserved:[{name:"Separate load",values:[{path:"payload",value:13.5}]}]};
const regions=["east.monitor.start","west.monitor.start"];
const regional=(points:number[],east:number,west:number):Request=>({
  settings:dispatchStudy.settings,stability:"observe",
  challenge:{factors:regions.map(path=>({path,values:points.slice()})),refinements:2},
  reserved:[{name:"Unequal reports",values:[{path:regions[0],value:east},{path:regions[1],value:west}]}]
});
export const dispatchGrid=regional([0,-.25,-.5],-.3,-.45);
export const dispatchLimit=regional([0,-.55,.25],-.29,-.435);
export const dispatchFocus=regional([-.55,.25],-.29,-.435);

export function challengeStudy(a:Assembly):Request|undefined{
  const original=exampleStudy(a);
  if(original===craneStudy)return craneGrid;
  if(original===dispatchStudy&&regions.every(p=>a.controls.get(p)===0))return dispatchGrid;
}
