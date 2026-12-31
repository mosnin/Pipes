import "server-only";
import {assemble} from "@/domain/studio/assemble";
import {EXAMPLES} from "@/domain/studio/examples";
import type {Study} from "@/domain/studio/modes/study";
import {inspect} from "@/domain/studio/scale/agent";
import type {LocalTables} from "@/domain/studio/scale/study";

// Process-local and bounded. Only this module can opt into this store, and
// the model always comes from a bundled example. Never index by source IDs,
// workspace data or a caller-supplied model. Keep both valid and failing
// outcomes of a complete run. An error or missing check is not reusable.
const grids=new Map<string,Study>();
const reuse:LocalTables=({book},run)=>{
  const key=JSON.stringify(book);
  const prior=grids.get(key);
  if(prior)return structuredClone(prior);
  const result=run();
  if(result.summary.complete&&!result.summary.invalid&&!result.summary.unchecked&&
    result.rows.every(r=>r.normal&&r.fine)&&
    Buffer.byteLength(key)+Buffer.byteLength(JSON.stringify(result))<=256*1024){
    if(grids.size>=8)grids.delete(grids.keys().next().value!);
    grids.set(key,structuredClone(result));
  }
  return result;
};

export async function inspectExample(id:string,query:unknown,offset?:number,limit?:number){
  const source=EXAMPLES.find(row=>row.id===id);
  if(!source)throw new Error("Choose a built-in example.");
  return inspect(assemble(source.build()),query,offset,limit,reuse);
}
