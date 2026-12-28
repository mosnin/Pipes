import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import type { Settings } from "../evaluate";
import { fail, parentOf } from "../format";
import { releaseId } from "../release";
import type { Account } from "./catalog";
import type { SimulationResult } from "@/domain/dynamics/simulate";
import type { Audit } from "./audit";

export const balanceFormat = "fabric1.balance.v1" as const;
// The digest binds agent pages to the same model and run configuration.
// It identifies the calculation, not the caller or the origin of the record.
export async function balanceId(source:string,b:Audit,settings:Settings={},exercise?:string){
  const config=[balanceFormat,source,settings,exercise,[b.scope,...b.also].sort(),b.anchor,b.first,b.last];
  return "fb_"+await sha256Hex(canonicalJson(config));
}

export const maxRecord=16*1024*1024;

export async function balanceFile(a:Assembly,b:Audit,exercise?:string,settings:Settings={}){
  const source=await releaseId(a.book);
  const id=await balanceId(source,b,settings,exercise);
  const report=JSON.stringify({format:balanceFormat,source,id,settings,exercise,
    method:a.book.method,time:a.book.time,result:b})+"\n";
  if(new TextEncoder().encode(report).length>maxRecord)fail("Shorten the interval or reduce the selected boundary before exporting.");
  return report;
}

// Numeric series only. Keep all free text including arbitrary unit strings
// out of CSV so spreadsheet applications cannot interpret it as a formula.
export function balanceCsv(b:Audit) {
  const h=b.history;
  const lines=h.times.map((time,i)=>[
    b.first+i,time,h.visible[i],h.transit[i],h.visible[i]+h.transit[i],h.net[i],h.adjusted[i],h.gap[i]
  ].join(","));
  return ["step,time,stock,transit,total,net_crossings,adjustments,residual",...lines,""].join("\r\n");
}

// Accumulate through installed ancestors once. The tree can compare every
// candidate boundary without running a solver or a full audit per row.
export function treeDelta(run:SimulationResult,q:Account,first:number,last:number) {
  const result=new Map<string,number>();
  function accumulate(path:string,x:number){
    for(;;){
      result.set(path,(result.get(path)??0)+x);
      if(!path)break;
      path=parentOf(path);
    }
  }
  for(const stock of q.stocks) {
    const values=run.series[stock.path];
    accumulate(stock.owner,values[last]-values[first]);
  }
  for(const ch of q.channels)if(ch.transit) {
    const values=run.material!.stored[ch.received];
    accumulate(ch.transit.owner,values[last]-values[first]);
  }
  return result;
}
