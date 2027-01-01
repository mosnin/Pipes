import {Q} from "@/domain/studio/invariance/fraction";

// Structured clone transfers bigint exactly and drops class prototypes.
// Reconstruct only rational fields from the local worker.
export function hydrate(value:unknown):unknown{
  if(!value||typeof value!=="object")return value;
  if(Array.isArray(value))return value.map(hydrate);
  if("n" in value&&typeof value.n==="bigint"&&"d" in value&&typeof value.d==="bigint")return new Q(value.n,value.d);
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,hydrate(v)]));
}
