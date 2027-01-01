import {z} from "zod";
import type {Assembly} from "@/domain/studio/assemble";
import {address,type Family} from "@/domain/studio/format";
import {regionsCases,regionsSizing} from "@/domain/studio/examples/regions-sizing";
import {policySchema,readPolicy} from "@/domain/studio/sizing/policy";
import type {Study} from "@/domain/studio/study";

const condition=z.record(address,z.number()).refine(row=>Object.keys(row).length<=16);
const config=z.strictObject({policy:policySchema,cases:z.strictObject({
  design:z.array(condition).min(1).max(32),validation:z.array(condition).max(32),
  objective:z.strictObject({reading:z.number().int().nonnegative(),direction:z.enum(["min","max"])}).optional(),
  maxDrift:z.number().min(0).max(2)
})});
export type Setup=z.output<typeof config>;
export function readSetup(input:unknown):Setup{
  const parsed=config.safeParse(input);
  if(!parsed.success)throw Error(parsed.error.issues.slice(0,2).map(i=>i.path.join(".")+" "+i.message).join(", "));
  readPolicy(parsed.data.policy);
  return parsed.data;
}
export function isNetwork(a:Assembly){
  return a.book.root==="network"&&a.book.family?.slots.length===32&&
    a.controls.has("load")&&a.controls.has("shift")&&a.scopes.has("east.unit8");
}
export function defaults(a:Assembly,f:Family):Setup{
  if(isNetwork(a)){
    const {design,validation,objective,maxDrift}=regionsCases;
    return {policy:regionsSizing,cases:{design,validation,objective,maxDrift}};
  }
  const options=Array.from(new Set(f.slots.flatMap(s=>s.options)));
  const price=new Map(f.variants.map(v=>[v.id,v.cost]));
  const max=f.slots.reduce((total,s)=>total+Math.max(...s.options.map(v=>price.get(v)!)),0);
  return {policy:{fields:[
    {id:"cost",unit:"units",source:{price:true},combine:"sum"},
    {id:"changes",unit:"positions",source:{table:[{option:"",value:0},...options.map(option=>({option,value:1}))]},combine:"sum"}
  ],rules:[{path:"",field:"cost",max},{path:"",field:"changes",min:1}],axis:{field:"changes",direction:"max"}},
    cases:{design:[{}],validation:[],maxDrift:.01}};
}
export function fromStudy(s?:Study):Setup|undefined{
  if(!s?.spec.sizing)return;
  const {design,validation,maxDrift,objective,sizing}=s.spec;
  return {policy:sizing.policy,cases:{design,validation,maxDrift,...(objective?{objective}:{})}};
}
export function count(n:string|number){
  return BigInt(n).toLocaleString("en-US");
}
export const prior="14129926622496892199";
