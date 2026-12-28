import type {Assembly} from "../assemble";
import {sliceNetwork} from "../failure/network";
import type {Group,RepairModel} from "./model";

function group(id:string,name:string,causes:string[],failPerHour:number,repairPerHour:number,failed=0):Group{
  return {id,name,causes,failPerHour,repairPerHour,failed};
}
function replicas(site:string){
  return ["alpha","beta","gamma"].map(slot=>site+"."+slot+".timeout");
}

// These are synthetic exponential clock rates for a sustained disruption.
// No attempt is made to infer rates from per-request probabilities.
export function incident():RepairModel{
  const common=["router","identity"];
  return {
    hours:8,reviews:8,crews:1,limitMinutes:35,
    groups:[
      group("router","Routing",["ingress"],.01,1),
      group("identity","Shared identity",["@identity"],.01,1),
      group("eastPower","East power",["east.power"],1/16,.5),
      group("westPower","West power",["west.power"],1/16,.5),
      group("east","East replicas",replicas("east"),1/8,1),
      group("west","West replicas",replicas("west"),1/8,1)
    ],
    policies:[
      {id:"replicas",name:"Replicas first",priority:[...common,"east","west","eastPower","westPower"]},
      {id:"east",name:"East first",priority:[...common,"east","eastPower","west","westPower"]},
      {id:"west",name:"West first",priority:[...common,"west","westPower","east","eastPower"]},
      {id:"power",name:"Power first",priority:[...common,"eastPower","westPower","east","west"]}
    ]
  };
}

export function exampleRepair(a:Assembly,path:string){
  const net=sliceNetwork(a,path);
  const keys=net.sources.map(v=>v.key);
  const demo=incident();
  const exampleKeys=demo.groups.flatMap(g=>g.causes);
  if(!path&&net.root==="down"&&keys.length===exampleKeys.length&&exampleKeys.every(k=>keys.includes(k))){
    return {example:true,model:demo};
  }
  const groups=net.sources.map(({key,event},i)=>group("g"+(i+1),event.name,[key],.01,1));
  const order=groups.map(g=>g.id);
  const model:RepairModel={hours:8,reviews:8,crews:1,groups,policies:[
    {id:"first",name:"Listed order",priority:order},
    ...(order.length>1?[{id:"last",name:"Reverse order",priority:order.slice().reverse()}]:[])
  ]};
  return {example:false,model};
}
