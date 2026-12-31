import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {capacity,kernel,type Demand} from "../capacity";
import {fail,MAX_QUANTITY} from "../format";
import {releaseId} from "../release";
import {layout,witness,type Ceiling,type Witness} from "./layout";
import {pressure} from "./pressure";

const point=({amount,peak,fits}:Witness):Ceiling=>({amount,peak,fits});

export function analyze(pool:Demand){
  const tree=layout(pool),base=witness(tree,0);
  if(pool.peak!==base.peak||pool.fits!==base.fits||tree.rows.length!==pool.declared+tree.gaps.length||
      pool.shares.some((s,i)=>s.peak!==base.held[i]))fail("Reopen the installed reservations.");
  const complete=tree.gaps.length===0;
  let last:Ceiling|null=null,first:Ceiling|null=null;
  const top=complete?base:witness(tree,MAX_QUANTITY);
  let checks=complete?1:2;
  if(!base.fits)first=point(base);
  else if(!complete){
    if(top.fits)last=point(top);
    else{
      last=point(base);
      first=point(top);
      while(first.amount-last.amount>1){
        const probe=point(witness(tree,last.amount+Math.floor((first.amount-last.amount)/2)));
        checks++;
        if(probe.fits)last=probe;
        else first=probe;
      }
    }
  }
  const evidence={instances:tree.rows.length,missing:tree.gaps.length,checks,limit:pool.limit,
    known:base.peak,worst:top.peak,last,first,
    status:!base.fits?"over" as const:complete?"complete" as const:"partial" as const};
  return {tree,evidence};
}
export type Review=ReturnType<typeof analyze>;

export async function study(a:Assembly,poolId:string,amount?:number){
  const pools=capacity(a);
  const index=pools.findIndex(p=>p.id===poolId);
  if(index<0)fail("Choose a resource declared on this system.");
  const pool=pools[index],{tree,evidence}=analyze(pool);
  const test=pressure(tree,amount??evidence.first?.amount??evidence.last?.amount??0);
  const experiment={amount:test.amount,peak:test.peak,simultaneous:test.simultaneous,
    minimum:test.count,previous:test.previous,selected:test.selected,replay:test.trace.peak};
  const data={format:"fabric1.reservation.v1" as const,source:await releaseId(a.book),pool:index,
    kernel:kernel.wasm,rows:tree.rows,evidence,experiment};
  const expected="fcap_"+await sha256Hex(canonicalJson(data));
  return {pool,tree,test,receipt:{...data,expected}};
}
export async function certificate(a:Assembly,poolId:string,amount?:number){
  return (await study(a,poolId,amount)).receipt;
}
export type Certificate=Awaited<ReturnType<typeof certificate>>;

export const printCertificate=(c:Certificate)=>JSON.stringify(c)+"\n";

export async function verifyFile(a:Assembly,pool:string,text:string,amount?:number){
  if(text.length>131072)fail("Choose a reservation file up to 128 KiB.");
  const fresh=await certificate(a,pool,amount);
  // Imported content is inert. Accept only our exact canonical export
  // with optional newline conversion. No parser, write or code execution.
  if(text.trim()!==printCertificate(fresh).trim())
    fail("This file does not match the selected resource, test amount and source revision.");
  return fresh;
}
