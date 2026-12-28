import { type Plant, type View, type Bounds, limits, Limit } from "./plant";
import { build } from "./arena";
import { solve, verifies } from "./solve";
import { audit, compile } from "./policy";

export function check(p:Plant,view:View,bounds:Bounds=limits) {
  try {
    const arena=build(p,view,bounds);
    const partition=solve(arena,bounds);
    if(!verifies(arena,partition))throw new Error("The policy partition could not be verified.");
    const units=arena.size.work+partition.work;
    if(partition.loss[0]>=0)return {status:"impossible" as const,arena,partition,units};
    const {device,origin}=compile(p,arena,partition);
    const review=audit(p,device,bounds);
    if(!review)throw new Error("The concrete controller replay failed verification.");
    return {status:"ready" as const,arena,partition,device,origin,review,units:units+review.work};
  } catch(error) {
    if(error instanceof Limit)return {status:"unknown" as const,reason:error.message};
    throw error;
  }
}
export type Result=ReturnType<typeof check>;
