import { profileId, reduce, type Overview } from "@/domain/studio/interfaces/reduce";
import type { Machine } from "@/domain/studio/interfaces/machine";

type OutputSide={id:string;overview:Overview};
export type Output={kind:"ready";before:OutputSide;after:OutputSide}|{kind:"issue";message:string};
const reply=(v:Output)=>self.postMessage(v);
async function side(m:Machine) {
  const overview=reduce(m);
  return {id:await profileId(overview.profile),overview};
}
self.onmessage=async({data}:{data:{before:Machine;after:Machine}})=>{
  try{
    const before=await side(data.before);
    const after=await side(data.after);
    reply({kind:"ready",before,after});
  }catch(e){reply({kind:"issue",message:e instanceof Error?e.message:"Cannot reduce both event models."});}
};
